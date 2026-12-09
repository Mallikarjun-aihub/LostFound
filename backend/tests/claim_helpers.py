from tests.helpers import make_item, signup


def claim_item(approve: bool = False):
    """A found report with one claim (optionally approved). Returns finder, claimant, item, claim."""
    finder, claimant = signup("finder@example.com", "Fiona Finder"), signup("cara@example.com", "Cara Claimant")
    item = make_item(finder)
    claim = claimant.post(f"/items/{item['id']}/claims", json={"answers": ["Red stitching"]}).json()
    if approve:
        claim = finder.patch(f"/claims/{claim['id']}/decision", json={"decision": "approve"}).json()
    return finder, claimant, item, claim
