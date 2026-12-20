"""Offline regression guards for the two pilot provisioning windows."""
import fnmatch
import json
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1] / "deploy" / "provisioning"
ACCOUNT = "873310977128"
REGION = "ap-south-1"
CF = f"arn:aws:cloudformation:{REGION}:{ACCOUNT}:"
POOL = f"arn:aws:cognito-idp:{REGION}:{ACCOUNT}:userpool/"
PILOT = "fogchain-pilot"


def policy(name):
    return json.loads((ROOT / f"FogChain{name}.json").read_text())


WINDOWS = [policy(name) for name in ("ComputeWindow", "WebWindow")]


def matching(action, resource):
    # Test action/ARN pairs separately from condition assertions. This is not IAM simulation.
    for doc in WINDOWS:
        for st in doc["Statement"]:
            scope = st["Resource"]
            if action in st["Action"] and any(
                fnmatch.fnmatchcase(resource, pattern)
                for pattern in ([scope] if isinstance(scope, str) else scope)
            ):
                yield st["Condition"]


class PilotWindowTests(unittest.TestCase):
    def test_limits_and_guards(self):
        for doc in WINDOWS:
            self.assertLessEqual(len(json.dumps(doc, separators=(",", ":"))), 6144)
            for st in doc["Statement"]:
                self.assertEqual(st["Effect"], "Allow")
                self.assertEqual(st["Condition"]["DateLessThan"]["aws:CurrentTime"], "2026-12-20T05:00:00Z")
                for action in st["Action"]:
                    self.assertNotIn("*", action)
                    self.assertNotIn(action, {
                        "cloudformation:DeleteStack", "iam:DeleteRolePermissionsBoundary",
                        "iam:PutRolePermissionsBoundary", "s3:DeleteBucket", "s3:DeleteObject",
                        "dynamodb:DeleteTable", "ecr:BatchDeleteImage", "ecr:DeleteRepository",
                    })

    def test_pool_creation_scope_and_tag_lifecycle(self):
        tag, = matching("cognito-idp:TagResource", POOL + "*")
        self.assertEqual(tag["StringEquals"], {
            "aws:CalledViaFirst": "cloudformation.amazonaws.com", "aws:RequestedRegion": REGION,
        })
        for action in ("ListTagsForResource", "UntagResource", "DeleteUserPool"):
            self.assertFalse(list(matching("cognito-idp:" + action, POOL + "*")))
            self.assertTrue(list(matching("cognito-idp:" + action, POOL + REGION + "_abc")))
        for wrong in (POOL.replace(REGION, "us-east-1"), POOL.replace(ACCOUNT, "000000000000")):
            self.assertFalse(list(matching("cognito-idp:TagResource", wrong + "*")))

    def test_review_and_mutation_scopes(self):
        stack = CF + "stack/fogchain-pilot/example"
        for action in ("DescribeEvents", "CreateStack", "CreateChangeSet", "ExecuteChangeSet", "DeleteChangeSet"):
            cond, = matching("cloudformation:" + action, stack)
            self.assertEqual(cond["Bool"]["aws:MultiFactorAuthPresent"], "true")
        self.assertTrue(list(matching("cloudformation:DescribeEvents", CF + "changeSet/fogchain-pilot-retry/id")))
        for path in ("stack/another/id", "changeSet/another/id"):
            self.assertFalse(list(matching("cloudformation:DescribeEvents", CF + path)))

    def test_runtime_ceiling(self):
        role = f"arn:aws:iam::{ACCOUNT}:role/{PILOT}-Runtime-example"
        for action in ("iam:CreateRole", "iam:PutRolePolicy"):
            cond, = matching(action, role)
            self.assertEqual(cond["StringEquals"]["iam:PermissionsBoundary"],
                             f"arn:aws:iam::{ACCOUNT}:policy/FogChainRuntimeLimit")
        cond, = matching("iam:PassRole", role)
        self.assertEqual(cond["StringEquals"]["iam:PassedToService"], "lambda.amazonaws.com")
        self.assertEqual({a for st in policy("RuntimeLimit")["Statement"] for a in st["Action"]}, {
            "logs:CreateLogStream", "logs:PutLogEvents", "dynamodb:GetItem",
            "dynamodb:PutItem", "dynamodb:UpdateItem",
        })

    def test_cleanup_is_forwarded_by_cloudformation(self):
        for action, resource in (
            ("iam:UntagRole", f"iam::{ACCOUNT}:role/{PILOT}-Runtime-example"),
            ("iam:ListRoleTags", f"iam::{ACCOUNT}:role/{PILOT}-Runtime-example"),
            ("lambda:UntagResource", f"lambda:{REGION}:{ACCOUNT}:function:{PILOT}"),
            ("dynamodb:UntagResource", f"dynamodb:{REGION}:{ACCOUNT}:table/{PILOT}"),
            ("logs:UntagResource", f"logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{PILOT}"),
            ("logs:UntagResource", f"logs:{REGION}:{ACCOUNT}:log-group:/aws/apigateway/{PILOT}"),
            ("cloudwatch:UntagResource", f"cloudwatch:{REGION}:{ACCOUNT}:alarm:{PILOT}-Errors"),
            ("sns:UntagResource", f"sns:{REGION}:{ACCOUNT}:{PILOT}"),
            ("s3:UntagResource", f"s3:::{PILOT}-{ACCOUNT}-{REGION}"),
            ("cloudfront:UntagResource", f"cloudfront::{ACCOUNT}:distribution/example"),
            ("apigateway:DELETE", f"apigateway:{REGION}::/tags/example"),
        ):
            cond, = matching(action, "arn:aws:" + resource)
            self.assertEqual(cond["StringEquals"]["aws:CalledViaFirst"], "cloudformation.amazonaws.com")
        cond, = matching("apigateway:PATCH", f"arn:aws:apigateway:{REGION}::/apis/example")
        self.assertEqual(cond["ForAnyValue:StringLike"]["aws:TagKeys"], "aws:cloudformation:*")
