"""Matching, visual similarity, AI assistant, and fraud-risk heuristics (PRD 5, 6.6, 6.13, 8).

All matches and risk signals are advisory only: human users and moderators make the final decision.
"""
import math
import re
from datetime import timedelta
from pathlib import Path

from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import Category, Item, Match, User

STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "was", "were", "have",
    "lost", "found", "item", "near", "around", "about", "into", "very", "some",
}

SUSPICIOUS_PATTERNS = [
    (re.compile(r"\b(wire transfer|western union|gift card|bitcoin|crypto|upfront fee|shipping fee)\b", re.I),
     "payment_or_fee_mention"),
    (re.compile(r"\b(pin code|cvv|bank account|social security|otp|one-time password)\b", re.I),
     "sensitive_credential_request"),
    (re.compile(r"(https?://\S+|wa\.me/|t\.me/)", re.I),
     "external_link_or_contact"),
]


def _tokens(text: str) -> set[str]:
    words = re.findall(r"[a-z0-9]{3,}", text.lower())
    return {w for w in words if w not in STOPWORDS}


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def compute_image_embedding(image_path: Path) -> list[float] | None:
    """Compute a 24-dim normalized RGB + 2x2 spatial quadrant color signature using Pillow."""
    if not image_path.exists():
        return None
    try:
        with Image.open(image_path) as img:
            small = img.convert("RGB").resize((16, 16))
            pixels = list(small.get_flattened_data() if hasattr(small, "get_flattened_data") else small.getdata())
    except Exception:
        return None
    # 4 quadrants x (mean R, mean G, mean B, std R, std G, std B) = 24 floats
    vec: list[float] = []
    for qy in range(2):
        for qx in range(2):
            q_pixels = [
                pixels[y * 16 + x]
                for y in range(qy * 8, (qy + 1) * 8)
                for x in range(qx * 8, (qx + 1) * 8)
            ]
            n = len(q_pixels)
            means = [sum(p[c] for p in q_pixels) / n / 255.0 for c in range(3)]
            stds = [
                math.sqrt(sum(((p[c] / 255.0) - means[c]) ** 2 for p in q_pixels) / n)
                for c in range(3)
            ]
            vec.extend(means)
            vec.extend(stds)
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [round(v / norm, 5) for v in vec]


def cosine_similarity(a: list[float] | None, b: list[float] | None) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0 or nb == 0:
        return 0.0
    return max(0.0, min(1.0, dot / (na * nb)))


def compute_risk_flags(db: Session, item: Item, user: User) -> tuple[float, list[str]]:
    """Compute advisory fraud/spam/duplicate risk signals for moderator review (PRD 5, 8)."""
    flags: list[str] = []
    score = 0.0
    combined = f"{item.title} {item.description}"
    for pattern, label in SUSPICIOUS_PATTERNS:
        if pattern.search(combined):
            flags.append(label)
            score += 0.35

    # Duplicate-listing detection: same user, same type, high token overlap in active items
    item_toks = _tokens(combined)
    if item_toks:
        recent = db.scalars(
            select(Item).where(
                Item.created_by_user_id == user.id,
                Item.id != item.id,
                Item.status.in_(("open", "claim_pending", "draft")),
            ).order_by(Item.created_at.desc()).limit(10)
        ).all()
        for other in recent:
            other_toks = _tokens(f"{other.title} {other.description}")
            if not other_toks:
                continue
            jaccard = len(item_toks & other_toks) / len(item_toks | other_toks)
            if jaccard >= 0.75:
                if "possible_duplicate" not in flags:
                    flags.append("possible_duplicate")
                    score += 0.3
                break

    return min(1.0, round(score, 2)), flags


def compute_matches_for_item(db: Session, source: Item, limit: int = 10) -> list[Match]:
    """Find and persist potential matches between opposite report types (Release 2 + 3)."""
    if source.status not in ("open", "claim_pending"):
        return []
    opposite = "FOUND" if source.report_type == "LOST" else "LOST"
    candidates = db.scalars(
        select(Item).where(
            Item.report_type == opposite,
            Item.status.in_(("open", "claim_pending")),
            Item.country_code == source.country_code,
            Item.created_by_user_id != source.created_by_user_id,
        ).options(selectinload(Item.category), selectinload(Item.images))
        .order_by(Item.created_at.desc())
        .limit(100)
    ).all()

    src_tokens = _tokens(f"{source.title} {source.description} {source.venue or ''} {source.approximate_location or ''}")
    src_cat_parent = source.category.parent_id or source.category_id

    existing = {
        m.candidate_item_id: m
        for m in db.scalars(select(Match).where(Match.source_item_id == source.id)).all()
    }

    scored: list[tuple[float, list[str], str, Item]] = []
    for cand in candidates:
        reasons: list[str] = []
        score = 0.0

        cand_cat_parent = cand.category.parent_id or cand.category_id
        if cand.category_id == source.category_id:
            score += 0.30
            reasons.append("Exact category match")
        elif cand_cat_parent == src_cat_parent:
            score += 0.15
            reasons.append("Related category")

        if cand.city.strip().lower() == source.city.strip().lower():
            score += 0.20
            reasons.append(f"Same city ({cand.city})")

        if (source.latitude is not None and source.longitude is not None
                and cand.latitude is not None and cand.longitude is not None):
            dist = haversine_km(source.latitude, source.longitude, cand.latitude, cand.longitude)
            if dist <= 5:
                score += 0.15
                reasons.append(f"Within {round(dist, 1)} km")
            elif dist <= 25:
                score += 0.08
                reasons.append(f"Within {round(dist, 1)} km")

        days_diff = abs((cand.event_at - source.event_at).total_seconds()) / 86400
        if days_diff <= 3:
            score += 0.15
            reasons.append("Reported within 3 days")
        elif days_diff <= 14:
            score += 0.08
            reasons.append("Reported within 2 weeks")

        cand_tokens = _tokens(f"{cand.title} {cand.description} {cand.venue or ''} {cand.approximate_location or ''}")
        overlap = src_tokens & cand_tokens
        if overlap:
            tok_score = min(0.25, 0.07 * len(overlap))
            score += tok_score
            reasons.append(f"Shared keywords: {', '.join(sorted(list(overlap))[:4])}")

        match_type = "metadata"
        if source.image_embedding and cand.image_embedding:
            vis = cosine_similarity(source.image_embedding, cand.image_embedding)
            if vis >= 0.78:
                score += round(0.25 * vis, 2)
                match_type = "visual"
                reasons.append("Visual similarity in photos")

        if score >= 0.25 and reasons:
            scored.append((min(0.99, round(score, 2)), reasons, match_type, cand))

    scored.sort(key=lambda x: x[0], reverse=True)
    out: list[Match] = []
    for score, reasons, match_type, cand in scored[:limit]:
        m = existing.get(cand.id)
        if m is None:
            m = Match(
                source_item_id=source.id, candidate_item_id=cand.id,
                score=score, reasons=reasons, match_type=match_type, status="suggested",
            )
            db.add(m)
        elif m.status == "suggested":
            m.score = score
            m.reasons = reasons
            m.match_type = match_type
        out.append(m)
    db.flush()
    return out


CATEGORY_KEYWORDS = {
    "phone": ["phone", "iphone", "samsung", "pixel", "android", "smartphone", "mobile"],
    "laptop or tablet": ["laptop", "macbook", "ipad", "tablet", "chromebook", "thinkpad"],
    "headphones": ["headphone", "airpods", "earbuds", "earphone", "sony", "bose"],
    "camera": ["camera", "canon", "nikon", "sony", "lens", "gopro"],
    "backpack": ["backpack", "rucksack", "schoolbag", "knapsack"],
    "wallet or purse": ["wallet", "purse", "cardholder", "coin pouch"],
    "keys": ["key", "keys", "keychain", "fob", "car key", "house key"],
    "glasses or sunglasses": ["glasses", "sunglasses", "spectacles", "ray-ban"],
    "watch or jewellery": [
        "watch", "bracelet", "necklace", "earring", "rolex", "apple watch",
        "wedding ring", "engagement ring", "gold ring", "silver ring", "diamond ring", "jewellery", "jewelry",
    ],
    "jacket or coat": ["jacket", "coat", "hoodie", "sweater", "scarf"],
    "passport": ["passport"],
    "id card or licence": ["id card", "driver", "licence", "license", "student id"],
    "payment card": ["credit card", "debit card", "visa", "mastercard", "bank card"],
    "cash & valuables": ["cash", "money", "notes", "currency"],
}


def suggest_listing_details(title: str, description: str, categories: list[Category]) -> dict:
    """AI-assisted category & description suggestions (PRD 5, Release 3)."""
    text = f"{title} {description}".lower()
    suggested_cat = None
    for cat in categories:
        if cat.is_blocked or not cat.is_active:
            continue
        kws = CATEGORY_KEYWORDS.get(cat.name.lower(), [cat.name.lower()])
        if any(re.search(rf"\b{re.escape(kw)}\b", text) for kw in kws):
            suggested_cat = {"id": cat.id, "name": cat.name}
            break

    tips: list[str] = []
    if len(description.strip()) < 40:
        tips.append("Add color, brand, size, and material to help identify the item.")
    if not any(c in text for c in ("black", "white", "blue", "red", "green", "silver", "gold", "brown", "grey", "gray")):
        tips.append("Mention the primary color(s) of the item.")
    if not any(w in text for w in ("brand", "apple", "samsung", "nike", "sony", "model")):
        tips.append("Include brand or model name if known (keep serial numbers private).")
    tips.append("Keep one unique identifying detail private for ownership verification.")

    return {
        "suggested_category": suggested_cat,
        "tips": tips,
        "suggested_questions": [
            "What unique mark, sticker, or damage does this item have?",
            "What was inside or attached to the item?",
        ],
    }


def help_assistant_answer(query: str) -> dict:
    """AI help assistant for platform guidance and search assistance (PRD 5, 6.13, Release 3)."""
    q = query.lower()
    if any(w in q for w in ("claim", "prove", "ownership", "verify")):
        return {
            "answer": (
                "To prove an item is yours, share specific details not visible in the public listing—such as "
                "unique scratches or stickers, serial number endings, lock-screen wallpaper, or exact contents "
                "inside a bag or wallet. Open the found listing, answer any verification questions, and click 'Contact finder' or 'This is mine' to submit your proof."
            ),
            "suggested_links": [{"label": "How it works", "path": "/how-it-works"}],
        }
    if any(w in q for w in ("safe", "handover", "meet", "scam", "otp")):
        return {
            "answer": (
                "Always meet in a public, staffed location during daytime. Never share passwords, "
                "PINs, or send upfront fees. You can also generate a one-time handover passcode on the claim page."
            ),
            "suggested_links": [{"label": "Safety & guidelines", "path": "/safety"}],
        }
    if any(w in q for w in ("passport", "id", "card", "cash", "weapon", "drug")):
        return {
            "answer": (
                "For IDs, passports, and payment cards, never upload photos showing document numbers—"
                "consider turning them in to a police station or issuing authority. Weapons or drugs must not be listed."
            ),
            "suggested_links": [{"label": "Safety & guidelines", "path": "/safety"}],
        }
    if any(w in q for w in ("lost", "found", "report", "search", "account", "register", "login", "password", "message", "map")):
        return {
            "answer": (
                "You can search active lost and found reports by keyword, category, country, city, date, or on the map. "
                "If you lost or found something, publish a quick report and use private in-app messaging to arrange a safe return."
            ),
            "suggested_links": [
                {"label": "Browse listings", "path": "/search"},
                {"label": "Report lost item", "path": "/report/lost"},
                {"label": "Report found item", "path": "/report/found"},
            ],
        }
    return {
        "answer": (
            "I can only help with Lost & Found platform questions—such as reporting lost or found items, "
            "searching listings, proving ownership, or safe handovers."
        ),
        "suggested_links": [{"label": "Browse listings", "path": "/search"}],
    }
