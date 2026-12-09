from tests.helpers import item_payload, make_item, make_lost, new_client, signup


def respond(client, lost_id, message="I think I found your backpack near the park.", found_id=None):
    return client.post(f"/items/{lost_id}/responses", json={"message": message, "found_item_id": found_id})


def test_finder_can_respond_and_owner_sees_it_without_contact_details(emails):
    owner, finder = signup("owner@example.com", "Olive Owner"), signup("finder@example.com", "Fred Finder")
    lost = make_lost(owner)
    emails.clear()
    r = respond(finder, lost["id"])
    assert r.status_code == 201
    assert [e["to"] for e in emails] == ["owner@example.com"]
    assert "finder@example.com" not in emails[0]["body"]
    seen = owner.get(f"/items/{lost['id']}/responses").json()
    assert len(seen) == 1 and seen[0]["message"].startswith("I think")
    assert "finder@example.com" not in owner.get(f"/items/{lost['id']}/responses").text


def test_response_rules():
    owner, finder = signup("owner@example.com"), signup("finder@example.com")
    lost = make_lost(owner)
    assert respond(owner, lost["id"]).json()["detail"] == "own_item"
    assert respond(signup("nov@example.com", verified=False), lost["id"]).json()["detail"] == "email_not_verified"
    assert respond(new_client(), lost["id"]).status_code == 401
    found = make_item(owner)
    assert respond(finder, found["id"]).json()["detail"] == "responses_not_open"  # only LOST reports
    assert respond(finder, lost["id"], message="short").status_code == 422
    for _ in range(3):
        assert respond(finder, lost["id"]).status_code == 201
    assert respond(finder, lost["id"]).status_code == 429  # at most 3 per finder per report


def test_response_can_link_the_finders_own_found_report():
    owner, finder, other = signup("owner@example.com"), signup("finder@example.com"), signup("other@example.com")
    lost = make_lost(owner)
    mine = make_item(finder, title="Grey backpack found")
    theirs = make_item(other, title="Someone else's report")
    assert respond(finder, lost["id"], found_id=theirs["id"]).json()["detail"] == "found_item_invalid"
    assert respond(finder, lost["id"], found_id=mine["id"]).status_code == 201
    linked = owner.get(f"/items/{lost['id']}/responses").json()[0]["found_item"]
    assert linked["id"] == mine["id"]


def test_only_the_owner_reads_and_acts_on_responses(emails):
    owner, finder, eve = signup("owner@example.com"), signup("finder@example.com"), signup("eve@example.com")
    lost = make_lost(owner)
    rid = respond(finder, lost["id"]).json()["id"]
    assert eve.get(f"/items/{lost['id']}/responses").status_code == 404
    assert finder.get(f"/items/{lost['id']}/responses").status_code == 404
    assert finder.patch(f"/responses/{rid}", json={"action": "dismiss"}).status_code == 404
    emails.clear()
    assert owner.patch(f"/responses/{rid}", json={"action": "request_found_report"}).json()["status"] == "found_report_requested"
    assert [e["to"] for e in emails] == ["finder@example.com"]
    assert owner.patch(f"/responses/{rid}", json={"action": "dismiss"}).json()["status"] == "dismissed"
