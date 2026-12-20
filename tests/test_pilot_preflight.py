"""Exercise the release gates without AWS, local credentials or a real stack."""
import json
import sys

import pytest

from deploy import preflight


@pytest.fixture
def pilot(tmp_path, monkeypatch):
    monkeypatch.setattr(preflight, "HERE", tmp_path / "deploy")
    preflight.HERE.mkdir()
    account = "123456789012"
    (preflight.HERE / "fogchain-deployer.json").write_text(json.dumps({
        "Statement": [{"Resource": f"arn:aws:lambda:ap-south-1:{account}:function:fogchain-pilot"}]
    }))
    responses = {
        "sts": {"Account": account, "Arn": f"arn:aws:iam::{account}:user/fogchain-deployer"},
        "freetier": {
            "accountPlanType": "FREE", "accountPlanStatus": "ACTIVE",
            "accountPlanExpirationDate": "2027-03-25T18:14:20Z",
            "accountPlanRemainingCredits": {"amount": 119.998541, "unit": "USD"},
        },
        "lambda": {"AccountLimit": {"UnreservedConcurrentExecutions": 10}},
        "cloudformation": {"Stacks": [{
            "StackStatus": "CREATE_COMPLETE",
            "Parameters": [
                {"ParameterKey": "Reserve", "ParameterValue": "shared"},
                {"ParameterKey": "SharedConcurrencyApproved", "ParameterValue": "yes"},
            ],
            "Outputs": [{"OutputKey": key, "OutputValue": "fixture"} for key in
                        ("SiteOrigin", "AuthOrigin", "Issuer", "ClientId", "ApiUrl", "Bucket")],
        }]},
    }
    monkeypatch.setattr(preflight, "aws", lambda service, *a, **kw: responses[service])
    return responses


def run(monkeypatch, *args):
    monkeypatch.setattr(sys, "argv", ["preflight.py", *args])
    preflight.main()


SHARED = ("--mode", "shared", "--owner-approved")


def test_ten_requires_explicit_shared_consent(pilot, monkeypatch, capsys):
    with pytest.raises(SystemExit, match="No automatic fallback"):
        run(monkeypatch)
    with pytest.raises(SystemExit, match="pending account-owner approval"):
        run(monkeypatch, "--mode", "shared")
    with pytest.raises(SystemExit):
        run(monkeypatch, "--owner-approved")
    run(monkeypatch, *SHARED)
    assert "Reserve=shared SharedConcurrencyApproved=yes" in capsys.readouterr().out


@pytest.mark.parametrize("limit", [0, 1, None, -1, "10", True])
def test_shared_rejects_insufficient_or_invalid_capacity(limit):
    with pytest.raises(SystemExit):
        preflight.check_capacity(limit, "shared", True)


def test_reservation_threshold():
    with pytest.raises(SystemExit):
        preflight.check_capacity(101, "reserved", False)
    assert preflight.check_capacity(102, "reserved", False) == {"Reserve": "2"}


@pytest.mark.parametrize("field, value", [
    ("accountPlanType", "PAID"), ("accountPlanStatus", "EXPIRED"),
    ("accountPlanRemainingCredits", {"amount": 0}),
])
def test_shared_does_not_bypass_plan_checks(pilot, monkeypatch, field, value):
    pilot["freetier"][field] = value
    with pytest.raises(SystemExit):
        run(monkeypatch, *SHARED)


def test_shared_does_not_bypass_identity(pilot, monkeypatch):
    pilot["sts"]["Arn"] += "-different"
    with pytest.raises(SystemExit, match="Wrong account"):
        run(monkeypatch, *SHARED)


def test_export_requires_matching_stack_and_approval(pilot, monkeypatch, tmp_path):
    out = tmp_path / ".local" / "pilot.json"
    with pytest.raises(SystemExit, match="differ"):
        run(monkeypatch, "--outputs")
    with pytest.raises(SystemExit, match="pending"):
        run(monkeypatch, "--mode", "shared", "--outputs")
    stack = pilot["cloudformation"]["Stacks"][0]
    stack["Parameters"][1]["ParameterValue"] = "no"
    with pytest.raises(SystemExit, match="differ"):
        run(monkeypatch, *SHARED, "--outputs")
    assert not out.exists()
    stack["Parameters"][1]["ParameterValue"] = "yes"
    run(monkeypatch, *SHARED, "--outputs")
    assert json.loads(out.read_text())["ApiUrl"] == "fixture"


def test_external_outputs_pin_the_table_stack_and_never_export_private_parameters(pilot, monkeypatch, tmp_path):
    account = pilot["sts"]["Account"]
    stack = pilot["cloudformation"]["Stacks"][0]
    stack["StackName"] = "fogchain-pilot-api"
    stack["StackId"] = f"arn:aws:cloudformation:ap-south-1:{account}:stack/fogchain-pilot-api/example"
    stack["Parameters"] += [
        {"ParameterKey": "Digest", "ParameterValue": preflight.PATCHED},
        {"ParameterKey": "FrontendOrigin", "ParameterValue": "https://fogchain.pages.dev"},
        {"ParameterKey": "AlertEmail", "ParameterValue": "private@example.invalid"},
    ]
    outputs = dict(SiteOrigin=preflight.PAGES, AuthOrigin=f"https://fogchain-{account}.auth.ap-south-1.amazoncognito.com",
                   ClientId="pilotclient", PoolId="ap-south-1_abc",
                   Issuer="https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_abc",
                   ApiUrl="https://sample.execute-api.ap-south-1.amazonaws.com", PrivateOutput="excluded")
    stack["Outputs"] = [{"OutputKey": k, "OutputValue": v} for k, v in outputs.items()]
    run(monkeypatch, *SHARED, "--external", "--outputs")
    cfg = json.loads((tmp_path / ".local" / "pages.json").read_text())
    assert cfg == {k: outputs[k] for k in ("SiteOrigin", "AuthOrigin", "Issuer", "ClientId", "ApiUrl")}
    assert not (tmp_path / ".local" / "pilot.json").exists()
    for entry in [*stack["Parameters"][2:4], *stack["Outputs"][:6]]:
        field = "ParameterValue" if "ParameterValue" in entry else "OutputValue"
        original = entry[field]
        entry[field] = "https://preview.fogchain.pages.dev"
        with pytest.raises(SystemExit, match="settings differ"):
            preflight.external_config(stack, account)
        entry[field] = original
    with pytest.raises(SystemExit, match="settings differ"):
        preflight.external_config({**stack, "StackName": "fogchain-pilot"}, account)
    with pytest.raises(SystemExit):
        run(monkeypatch, "--external", "--outputs")
