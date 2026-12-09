from sqlalchemy import select

from app.database import SessionLocal
from app.models import Message
from tests.claim_helpers import claim_item
from tests.helpers import make_item, make_lost, new_client, signup, user_id


def flag(client, target_type, target_id, reason="spam", details=None):
    return client.post("/flags", json={"target_type": target_type, "target_id": target_id, "reason": reason, "details": details})


# ---------- who can reach the admin area ----------

def test_ordinary_users_and_visitors_cannot_use_admin_endpoints():
    ann = signup("ann@example.com")
    paths = ["/admin/analytics", "/admin/reports", "/admin/items", "/admin/users", "/admin/claims", "/admin/appeals"]
    for p in paths:
        assert ann.get(p).status_code == 403, p
        assert new_client().get(p).status_code == 401, p
    assert ann.get("/admin/audit-logs").status_code == 403


def test_audit_log_and_roles_are_admin_only():
    mod = signup("mod@example.com", role="moderator")
    assert mod.get("/admin/audit-logs").status_code == 403
    other = signup("other@example.com")
    assert mod.patch(f"/admin/users/{user_id('other@example.com')}/role", json={"role": "admin"}).status_code == 403
    admin = signup("root@example.com", role="admin")
    assert admin.patch(f"/admin/users/{user_id('other@example.com')}/role", json={"role": "moderator"}).json()["role"] == "moderator"
    assert admin.patch(f"/admin/users/{user_id('root@example.com')}/role", json={"role": "user"}).status_code == 403  # no self-lockout
    assert other.get("/admin/reports").status_code == 200  # role takes effect on the next request


# ---------- abuse reports ----------

def test_report_an_item_and_moderator_hides_it(emails):
    ann, eve = signup("ann@example.com"), signup("eve@example.com")
    item = make_item(ann)
    assert flag(eve, "item", item["id"], "scam", "Looks fake").status_code == 201
    assert flag(eve, "item", item["id"]).json()["detail"] == "already_reported"
    assert flag(eve, "item", "not-a-uuid").status_code == 404

    mod = signup("mod@example.com", role="moderator")
    queue = mod.get("/admin/reports").json()
    assert queue["total"] == 1 and queue["items"][0]["target"]["label"] == "Black leather wallet"
    emails.clear()
    assert mod.patch(f"/admin/items/{item['id']}/status", json={"action": "hide", "reason": "Reported as scam"}).json()["status"] == "hidden"
    assert mod.patch(f"/admin/reports/{queue['items'][0]['id']}", json={"status": "resolved", "note": "Hidden"}).status_code == 200
    assert mod.patch(f"/admin/reports/{queue['items'][0]['id']}", json={"status": "resolved", "note": "again"}).status_code == 409
    assert [e["to"] for e in emails] == ["ann@example.com"]  # the owner is told, with the reason

    # hidden: gone for the public, still visible to the owner with the reason
    assert eve.get(f"/items/{item['id']}").status_code == 404
    assert eve.get("/items").json()["total"] == 0
    mine = ann.get(f"/items/{item['id']}").json()
    assert mine["status"] == "hidden" and mine["status_reason"] == "Reported as scam"
    assert ann.patch(f"/items/{item['id']}", json={"title": "Changed while hidden"}).json()["detail"] == "report_locked"
    assert eve.get("/items", params={"q": "wallet"}).json()["total"] == 0

    admin = signup("root@example.com", role="admin")
    actions = [(l["action"], l["actor"]) for l in admin.get("/admin/audit-logs").json()["items"]]
    assert ("item.status_changed", "Test User") in actions and any(a == "flag.resolved" for a, _ in actions)


def test_moderator_actions_need_a_reason_and_restore_returns_the_previous_status():
    ann = signup("ann@example.com")
    item = make_item(ann)
    mod = signup("mod@example.com", role="moderator")
    assert mod.patch(f"/admin/items/{item['id']}/status", json={"action": "hide", "reason": ""}).status_code == 422
    mod.patch(f"/admin/items/{item['id']}/status", json={"action": "hide", "reason": "Needs review"})
    assert mod.patch(f"/admin/items/{item['id']}/status", json={"action": "restore", "reason": "All fine"}).json()["status"] == "open"
    assert ann.get(f"/items/{item['id']}").json()["status"] == "open"


def test_owner_deleted_reports_cannot_be_resurrected_by_moderators():
    ann = signup("ann@example.com")
    item = make_item(ann)
    ann.delete(f"/items/{item['id']}")
    mod = signup("mod@example.com", role="moderator")
    r = mod.patch(f"/admin/items/{item['id']}/status", json={"action": "restore", "reason": "Please come back"})
    assert r.status_code == 409


def test_appeal_flow():
    ann = signup("ann@example.com")
    item = make_item(ann)
    appeal = lambda: ann.post("/appeals", json={"item_id": item["id"], "message": "This is a genuine found item."})
    assert appeal().status_code == 404  # nothing to appeal yet
    mod = signup("mod@example.com", role="moderator")
    mod.patch(f"/admin/items/{item['id']}/status", json={"action": "remove", "reason": "Mistaken policy call"})
    assert ann.get(f"/items/{item['id']}").json()["status"] == "removed"  # owner can still see it, to appeal
    assert appeal().status_code == 201 and appeal().json()["detail"] == "appeal_exists"
    open_appeals = mod.get("/admin/appeals").json()
    assert len(open_appeals) == 1 and open_appeals[0]["item_status"] == "removed"
    r = mod.patch(f"/admin/appeals/{open_appeals[0]['id']}", json={"status": "accepted", "note": "Our mistake"})
    assert r.status_code == 200
    assert ann.get(f"/items/{item['id']}").json()["status"] == "open"
    assert ann.get("/appeals/mine").json()[0]["status"] == "accepted"
    assert signup("eve@example.com").post("/appeals", json={"item_id": item["id"], "message": "Not even my item"}).status_code == 404


def test_flag_targets_are_checked():
    finder, claimant, item, claim = claim_item()
    eve = signup("eve@example.com")
    assert flag(eve, "claim", claim["id"]).status_code == 404  # not a participant
    assert flag(claimant, "claim", claim["id"]).status_code == 201
    assert flag(eve, "user", str(user_id("eve@example.com"))).status_code == 404  # cannot report yourself
    assert flag(eve, "user", str(user_id("finder@example.com"))).status_code == 201
    assert flag(new_client(), "item", item["id"]).status_code == 401
    draft = make_item(finder, publish=False)
    assert flag(eve, "item", draft["id"]).status_code == 404  # cannot report what you cannot see


def test_flagged_message_text_is_shown_to_moderators_only_through_the_report():
    finder, claimant, item, claim = claim_item(approve=True)
    conv = claim["conversation_id"]
    claimant.post(f"/conversations/{conv}/messages", json={"body": "Send me money first or no deal"})
    with SessionLocal() as db:
        msg_id = str(db.scalar(select(Message.id)))
    assert flag(finder, "message", msg_id, "scam").status_code == 201
    assert flag(signup("eve@example.com"), "message", msg_id).status_code == 404
    mod = signup("mod@example.com", role="moderator")
    report = mod.get("/admin/reports").json()["items"][0]
    assert report["target"]["snippet"] == "Send me money first or no deal"


def test_finder_response_can_be_reported_by_the_owner():
    owner, finder = signup("owner@example.com"), signup("finder@example.com")
    lost = make_lost(owner)
    rid = finder.post(f"/items/{lost['id']}/responses", json={"message": "Pay me and I will return it"}).json()["id"]
    assert flag(finder, "item_response", rid).status_code == 404
    assert flag(owner, "item_response", rid, "scam").status_code == 201


# ---------- users ----------

def test_suspending_a_user_signs_them_out_and_blocks_login(emails):
    ann = signup("ann@example.com")
    mod, admin = signup("mod@example.com", role="moderator"), signup("root@example.com", role="admin")
    target = str(user_id("ann@example.com"))
    assert mod.patch(f"/admin/users/{target}/status", json={"account_status": "suspended", "reason": ""}).status_code == 422
    assert mod.patch(f"/admin/users/{target}/status", json={"account_status": "suspended", "reason": "Repeated scams"}).status_code == 200
    assert ann.get("/users/me").status_code == 401
    assert ann.post("/auth/refresh").status_code == 401
    from tests.conftest import login
    assert login(new_client(), "ann@example.com").status_code == 403
    assert mod.patch(f"/admin/users/{target}/status", json={"account_status": "active", "reason": "Appeal accepted"}).status_code == 200
    assert login(new_client(), "ann@example.com").status_code == 200
    # moderators cannot touch other staff or themselves
    assert mod.patch(f"/admin/users/{user_id('root@example.com')}/status", json={"account_status": "suspended", "reason": "coup"}).status_code == 403
    assert mod.patch(f"/admin/users/{user_id('mod@example.com')}/status", json={"account_status": "suspended", "reason": "oops"}).status_code == 403
    assert admin.get("/admin/users", params={"q": "ann@"}).json()["total"] == 1


# ---------- analytics ----------

def test_analytics_and_public_stats():
    finder, claimant, item, claim = claim_item(approve=True)
    claimant.post(f"/claims/{claim['id']}/handover/confirm")
    make_lost(signup("owner@example.com"))
    admin = signup("root@example.com", role="admin")
    a = admin.get("/admin/analytics").json()
    assert a["returned"] == 1 and a["active_lost"] == 1 and a["active_found"] == 0
    assert a["users_total"] >= 4 and a["avg_hours_to_resolution"] is not None
    assert a["by_category"][0]["name"] == "Phones & Electronics"
    public = new_client().get("/stats/public").json()
    assert public == {"active_lost": 1, "active_found": 0, "returned": 1}
    cats = new_client().get("/categories").json()
    assert any(c["is_high_risk"] for c in cats) and any(c["parent_id"] == 1 for c in cats)
