"""Messaging: supports both Release 1 claim-linked handover threads and Release 2 general report threads."""
import uuid
from collections import defaultdict
from datetime import timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app import rate_limit
from app.database import get_db
from app.deps import get_current_user
from app.models import Claim, Conversation, Item, Message, User, UserBlock
from app.schemas_reports import ConversationSummary, MessageIn, MessageOut
from app.security import now_utc
from app.services.notifications import notify

router = APIRouter(tags=["messages"])

# Active WebSocket connections per conversation_id
_ws_rooms: dict[str, set[WebSocket]] = defaultdict(set)


def _is_blocked(db: Session, user_a: uuid.UUID, user_b: uuid.UUID) -> bool:
    return db.scalar(
        select(UserBlock).where(
            or_(
                (UserBlock.blocker_user_id == user_a) & (UserBlock.blocked_user_id == user_b),
                (UserBlock.blocker_user_id == user_b) & (UserBlock.blocked_user_id == user_a),
            )
        )
    ) is not None


def _participant(db: Session, conversation_id: uuid.UUID, user: User) -> tuple[Conversation, Claim | None, Item, str, uuid.UUID]:
    conv = db.get(Conversation, conversation_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="not_found")
    item = db.get(Item, conv.related_item_id)
    if item is None:
        raise HTTPException(status_code=404, detail="not_found")

    if conv.related_claim_id is not None:
        claim = db.get(Claim, conv.related_claim_id)
        if claim is None:
            raise HTTPException(status_code=404, detail="not_found")
        if user.id == claim.claimant_user_id:
            return conv, claim, item, "claimant", item.created_by_user_id
        if user.id == item.created_by_user_id:
            return conv, claim, item, "finder", claim.claimant_user_id
        raise HTTPException(status_code=404, detail="not_found")

    # General report-linked conversation (Release 2)
    if user.id == conv.participant_a_id:
        return conv, None, item, "inquirer", conv.participant_b_id
    if user.id == conv.participant_b_id:
        return conv, None, item, "owner", conv.participant_a_id
    raise HTTPException(status_code=404, detail="not_found")


def _read_only(db: Session, conv: Conversation, claim: Claim | None, item: Item, user_id: uuid.UUID, other_id: uuid.UUID) -> bool:
    if _is_blocked(db, user_id, other_id):
        return True
    if claim is not None:
        return claim.status != "approved" or (claim.handover is not None and claim.handover.status != "arranging")
    return item.status not in ("open", "claim_pending")


@router.post("/items/{item_id}/conversations", status_code=201, response_model=ConversationSummary)
def start_item_conversation(
    item_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Start or fetch a Release 2 private conversation about any open report."""
    item = db.get(Item, item_id)
    if item is None or item.status not in ("open", "claim_pending"):
        raise HTTPException(status_code=404, detail="not_found")
    if item.created_by_user_id == user.id:
        raise HTTPException(status_code=409, detail="own_item")
    if _is_blocked(db, user.id, item.created_by_user_id):
        raise HTTPException(status_code=403, detail="user_blocked")

    conv = db.scalar(
        select(Conversation).where(
            Conversation.related_item_id == item.id,
            Conversation.related_claim_id.is_(None),
            Conversation.participant_a_id == user.id,
            Conversation.participant_b_id == item.created_by_user_id,
        )
    )
    if conv is None:
        conv = Conversation(
            related_item_id=item.id,
            related_claim_id=None,
            participant_a_id=user.id,
            participant_b_id=item.created_by_user_id,
        )
        db.add(conv)
        db.commit()
        db.refresh(conv)

    other = db.get(User, item.created_by_user_id)
    return ConversationSummary(
        id=conv.id, claim_id=None, item_id=item.id, other_user_id=other.id,
        item_title=item.title, other_display_name=other.display_name, my_role="inquirer",
        last_message=None, last_message_at=None, unread=0, read_only=False,
    )


@router.get("/conversations", response_model=list[ConversationSummary])
def my_conversations(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    # Claim-linked conversations
    claim_rows = db.execute(
        select(Conversation, Claim, Item).join(Claim, Claim.id == Conversation.related_claim_id)
        .join(Item, Item.id == Conversation.related_item_id)
        .where(or_(Claim.claimant_user_id == user.id, Item.created_by_user_id == user.id))
        .order_by(Conversation.created_at.desc())
    ).all()

    # General report-linked conversations (Release 2)
    direct_rows = db.execute(
        select(Conversation, Item).join(Item, Item.id == Conversation.related_item_id)
        .where(
            Conversation.related_claim_id.is_(None),
            or_(Conversation.participant_a_id == user.id, Conversation.participant_b_id == user.id),
        )
        .order_by(Conversation.created_at.desc())
    ).all()

    out: list[ConversationSummary] = []
    for conv, claim, item in claim_rows:
        role = "claimant" if claim.claimant_user_id == user.id else "finder"
        other_id = item.created_by_user_id if role == "claimant" else claim.claimant_user_id
        other = db.get(User, other_id)
        last = db.scalar(select(Message).where(Message.conversation_id == conv.id).order_by(Message.created_at.desc()).limit(1))
        unread = db.scalar(select(func.count()).select_from(Message).where(
            Message.conversation_id == conv.id, Message.sender_user_id != user.id, Message.read_at.is_(None))) or 0
        out.append(ConversationSummary(
            id=conv.id, claim_id=claim.id, item_id=item.id, other_user_id=other_id,
            item_title=item.title, other_display_name=other.display_name, my_role=role,
            last_message=last.body[:80] if last else None, last_message_at=last.created_at if last else None,
            unread=unread, read_only=_read_only(db, conv, claim, item, user.id, other_id)))

    for conv, item in direct_rows:
        role = "inquirer" if conv.participant_a_id == user.id else "owner"
        other_id = conv.participant_b_id if role == "inquirer" else conv.participant_a_id
        other = db.get(User, other_id)
        last = db.scalar(select(Message).where(Message.conversation_id == conv.id).order_by(Message.created_at.desc()).limit(1))
        unread = db.scalar(select(func.count()).select_from(Message).where(
            Message.conversation_id == conv.id, Message.sender_user_id != user.id, Message.read_at.is_(None))) or 0
        out.append(ConversationSummary(
            id=conv.id, claim_id=None, item_id=item.id, other_user_id=other_id,
            item_title=item.title, other_display_name=other.display_name, my_role=role,
            last_message=last.body[:80] if last else None, last_message_at=last.created_at if last else None,
            unread=unread, read_only=_read_only(db, conv, None, item, user.id, other_id)))
    return out


@router.get("/conversations/{conversation_id}/messages", response_model=list[MessageOut])
def read_messages(conversation_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    conv, claim, item, role, _ = _participant(db, conversation_id, user)
    msgs = db.scalars(select(Message).where(Message.conversation_id == conv.id, Message.moderation_status == "visible")
                      .order_by(Message.created_at)).all()
    now = now_utc()
    for m in msgs:
        if m.sender_user_id != user.id and m.read_at is None:
            m.read_at = now
    db.commit()

    def _sender_role(sender_id: uuid.UUID) -> str:
        if claim is not None:
            return "claimant" if sender_id == claim.claimant_user_id else "finder"
        return "owner" if sender_id == item.created_by_user_id else "inquirer"

    return [MessageOut(id=m.id, body=m.body, created_at=m.created_at, mine=m.sender_user_id == user.id,
                       sender_role=_sender_role(m.sender_user_id)) for m in msgs]


@router.post("/conversations/{conversation_id}/messages", status_code=201, response_model=MessageOut)
async def send_message(
    conversation_id: uuid.UUID, body: MessageIn, background: BackgroundTasks,
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    rate_limit.hit(f"message:{user.id}", 30, 300)
    conv, claim, item, role, other_id = _participant(db, conversation_id, user)
    if _is_blocked(db, user.id, other_id):
        raise HTTPException(status_code=403, detail="user_blocked")
    if _read_only(db, conv, claim, item, user.id, other_id):
        raise HTTPException(status_code=409, detail="conversation_closed")
    last = db.scalar(select(Message).where(Message.conversation_id == conv.id).order_by(Message.created_at.desc()).limit(1))
    msg = Message(conversation_id=conv.id, sender_user_id=user.id, body=body.body)
    db.add(msg)
    db.commit()

    send_mail = (
        last is None
        or last.sender_user_id != user.id
        or now_utc() - last.created_at > timedelta(hours=1)
    )
    other = db.get(User, other_id)
    link = f"/claims/{claim.id}" if claim else "/messages"
    if send_mail and other:
        notify(background, other, "New message",
               f'You have a new message about "{item.title}".', link,
               db=db, notif_type="messages", essential=False)
        db.commit()

    out = MessageOut(id=msg.id, body=msg.body, created_at=msg.created_at, mine=True, sender_role=role)
    room = _ws_rooms.get(str(conv.id), set())
    for ws in list(room):
        try:
            await ws.send_json({"type": "message", "conversation_id": str(conv.id)})
        except Exception:
            room.discard(ws)
    return out


@router.websocket("/ws/conversations/{conversation_id}")
async def conversation_ws(websocket: WebSocket, conversation_id: uuid.UUID):
    await websocket.accept()
    key = str(conversation_id)
    _ws_rooms[key].add(websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        _ws_rooms[key].discard(websocket)
