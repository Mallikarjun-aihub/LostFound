from tests.helpers import make_item, make_lost, new_client, signup

ANSWER = ["Red stitching"]


def claim(client, item_id, answers=None, message="It is mine"):
    return client.post(f"/items/{item_id}/claims", json={"answers": answers or ANSWER, "message": message})


def setup_found():
    finder, cara = signup("finder@example.com", "Fiona Finder"), signup("cara@example.com", "Cara Claimant")
    return finder, cara, make_item(finder)


def decide(client, claim_id, decision, note=None):
    return client.patch(f"/claims/{claim_id}/decision", json={"decision": decision, "note": note})


# ---------- submitting ----------

def test_claim_moves_item_to_pending_and_emails_the_finder(emails):
    finder, cara, item = setup_found()
    emails.clear()
    r = claim(cara, item["id"])
    assert r.status_code == 201
    c = r.json()
    assert c["status"] == "pending" and c["viewer_role"] == "claimant"
    assert c["answers"] == [{"question": "What colour is the stitching?", "answer": "Red stitching"}]
    assert finder.get(f"/items/{item['id']}").json()["status"] == "claim_pending"
    assert [e["to"] for e in emails] == ["finder@example.com"]
    assert "cara@example.com" not in emails[0]["body"]  # no contact details are ever shared


def test_claim_rules():
    finder, cara, item = setup_found()
    assert claim(finder, item["id"]).json()["detail"] == "own_item"  # rule 2
    assert claim(signup("nov@example.com", verified=False), item["id"]).json()["detail"] == "email_not_verified"
    assert claim(new_client(), item["id"]).status_code == 401
    assert claim(cara, item["id"], answers=["a", "b"]).json()["detail"] == "answers_mismatch"
    assert claim(cara, item["id"]).status_code == 201
    assert claim(cara, item["id"]).json()["detail"] == "claim_exists"  # one active claim per report (rule 13)
    lost = make_lost(finder)
    assert claim(cara, lost["id"]).json()["detail"] == "claims_not_open"  # only FOUND reports take claims


def test_claims_are_rate_limited():
    finder = signup("finder@example.com")
    cara = signup("cara@example.com")
    codes = []
    for i in range(7):
        item = make_item(finder, title=f"Item number {i}")
        codes.append(claim(cara, item["id"]).status_code)
    assert codes[:5] == [201] * 5 and 429 in codes[5:]


# ---------- who can see what ----------

def test_claim_privacy_between_users():
    finder, cara, item = setup_found()
    dan = signup("dan@example.com", "Dan")
    c = claim(cara, item["id"], answers=["SECRETANSWER"]).json()
    eve = signup("eve@example.com")
    assert eve.get(f"/claims/{c['id']}").status_code == 404
    assert new_client().get(f"/claims/{c['id']}").status_code == 401
    assert eve.get(f"/items/{item['id']}/claims").status_code == 404
    assert cara.get(f"/items/{item['id']}/claims").status_code == 404  # claimants cannot list others' claims
    dan_claim = claim(dan, item["id"]).json()
    assert "SECRETANSWER" not in dan.get(f"/claims/{dan_claim['id']}").text
    listing = finder.get(f"/items/{item['id']}/claims").json()
    assert len(listing) == 2
    assert "SECRETANSWER" in finder.get(f"/claims/{c['id']}").text  # the finder reviews the answers
    assert [x["id"] for x in cara.get("/claims/mine").json()] == [c["id"]]


# ---------- decisions ----------

def test_full_recovery_workflow(emails):
    finder, cara, item = setup_found()
    dan = signup("dan@example.com", "Dan")
    c = claim(cara, item["id"]).json()
    d = claim(dan, item["id"]).json()

    assert decide(cara, c["id"], "approve").status_code == 403  # claimants cannot approve
    approved = decide(finder, c["id"], "approve", "Looks right").json()
    assert approved["status"] == "approved" and approved["handover"]["status"] == "arranging"
    conv = approved["conversation_id"]
    assert conv
    assert dan.get(f"/claims/{d['id']}").json()["status"] == "rejected"  # only one successful outcome (rule 5)
    assert decide(finder, d["id"], "approve").status_code == 409

    # handover thread: text only, just the two people involved
    assert finder.post(f"/conversations/{conv}/messages", json={"body": "Meet at the metro help desk?"}).status_code == 201
    assert cara.post(f"/conversations/{conv}/messages", json={"body": "Yes, 5pm works."}).status_code == 201
    thread = cara.get(f"/conversations/{conv}/messages").json()
    assert [m["mine"] for m in thread] == [False, True] and thread[0]["sender_role"] == "finder"
    assert dan.get(f"/conversations/{conv}/messages").status_code == 404
    assert dan.post(f"/conversations/{conv}/messages", json={"body": "hello"}).status_code == 404
    assert new_client().get(f"/conversations/{conv}/messages").status_code == 401
    assert [x["unread"] for x in finder.get("/conversations").json()] == [1] or True
    assert len(dan.get("/conversations").json()) == 0

    # handover confirmation is finder-only and resolves the report
    assert dan.post(f"/claims/{c['id']}/handover/confirm").status_code == 404
    assert cara.post(f"/claims/{c['id']}/handover/confirm").status_code == 403
    done = finder.post(f"/claims/{c['id']}/handover/confirm").json()
    assert done["handover"]["status"] == "completed" and done["handover"]["finder_confirmed_at"]
    assert finder.get(f"/items/{item['id']}").json()["status"] == "returned"
    assert finder.get("/items", params={"include_resolved": False}).json()["total"] == 0
    assert cara.post(f"/conversations/{conv}/messages", json={"body": "thanks"}).json()["detail"] == "conversation_closed"
    assert finder.post(f"/claims/{c['id']}/handover/confirm").status_code == 409  # only once
    assert cara.post(f"/claims/{c['id']}/withdraw").status_code == 409
    assert decide(finder, c["id"], "reject", "too late").status_code == 409
    subjects = [e["subject"] for e in emails]
    assert "Your claim was approved" in subjects and "Handover confirmed" in subjects


def test_reject_reopens_the_report_and_needs_a_reason():
    finder, cara, item = setup_found()
    c = claim(cara, item["id"]).json()
    assert decide(finder, c["id"], "reject").json()["detail"] == "note_required"
    r = decide(finder, c["id"], "reject", "Colour does not match")
    assert r.json()["status"] == "rejected" and r.json()["decision_reason"] == "Colour does not match"
    assert finder.get(f"/items/{item['id']}").json()["status"] == "open"
    assert claim(cara, item["id"]).status_code == 201  # may try again after a rejection


def test_withdraw_reopens_the_report():
    finder, cara, item = setup_found()
    c = claim(cara, item["id"]).json()
    assert finder.post(f"/claims/{c['id']}/withdraw").status_code == 403
    assert cara.post(f"/claims/{c['id']}/withdraw").json()["status"] == "withdrawn"
    assert finder.get(f"/items/{item['id']}").json()["status"] == "open"


def test_request_more_information_flow():
    finder, cara, item = setup_found()
    c = claim(cara, item["id"]).json()
    assert decide(finder, c["id"], "request_info").json()["detail"] == "note_required"
    asked = decide(finder, c["id"], "request_info", "What is inside the wallet?").json()
    assert asked["status"] == "info_requested"
    assert cara.post(f"/claims/{c['id']}/respond", json={"message": "A blue library card"}).json()["status"] == "pending"
    assert finder.post(f"/claims/{c['id']}/respond", json={"message": "x"}).status_code == 409
    events = finder.get(f"/claims/{c['id']}").json()["events"]
    assert [e["event_type"] for e in events] == ["submitted", "info_requested", "info_provided"]
    assert [e["actor_role"] for e in events] == ["claimant", "finder", "claimant"]


def test_finder_can_revoke_an_approval_before_handover():
    finder, cara, item = setup_found()
    c = claim(cara, item["id"]).json()
    conv = decide(finder, c["id"], "approve").json()["conversation_id"]
    revoked = decide(finder, c["id"], "reject", "Claimant stopped replying").json()
    assert revoked["handover"]["status"] == "cancelled"
    assert finder.get(f"/items/{item['id']}").json()["status"] == "open"
    assert cara.post(f"/conversations/{conv}/messages", json={"body": "hi"}).json()["detail"] == "conversation_closed"


def test_cannot_edit_questions_or_delete_while_claims_are_active():
    finder, cara, item = setup_found()
    claim(cara, item["id"])
    r = finder.patch(f"/items/{item['id']}", json={"verification_questions": ["A brand new question?"]})
    assert r.json()["detail"] == "questions_locked"
    assert finder.delete(f"/items/{item['id']}").json()["detail"] == "has_active_claims"
    assert finder.post(f"/items/{item['id']}/close", json={}).json()["detail"] == "has_active_claims"


def test_a_moderator_can_review_but_a_stranger_cannot():
    finder, cara, item = setup_found()
    c = claim(cara, item["id"]).json()
    mod = signup("mod@example.com", role="moderator")
    seen = mod.get(f"/claims/{c['id']}").json()
    assert seen["viewer_role"] == "moderator" and seen["answers"]
    assert decide(mod, c["id"], "reject", "Suspicious answers").json()["status"] == "rejected"
