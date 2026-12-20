"""Offline guards for the external pilot. No AWS credentials or simulator needed."""
import csv
import fnmatch
import json
import unittest
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1] / 'deploy'
DIR = ROOT / 'provisioning' / 'external'
REGION = 'ap-south-1'
ACCOUNT = '873310977128'
CF = f'arn:aws:cloudformation:{REGION}:{ACCOUNT}:'
STACK = CF + 'stack/fogchain-pilot-api/id'
ROLE = f'arn:aws:iam::{ACCOUNT}:role/fogchain-pilot-api-Runtime-AbCd1234'
LIMIT = f'arn:aws:iam::{ACCOUNT}:policy/FogChainRuntimeLimit'
POOL = f'arn:aws:cognito-idp:{REGION}:{ACCOUNT}:userpool/'
API = f'arn:aws:apigateway:{REGION}::/apis'
EXPIRY = '2026-12-20T05:00:00Z'
VIA = 'cloudformation.amazonaws.com'


def policy(name):
    return json.loads((DIR / ('FogChain' + name + '.json')).read_text())


def many(value):
    return [value] if isinstance(value, str) else value


WINDOWS = [policy(k + 'Window') for k in ('Foundation', 'Compute', 'Web')]
GRANTS = [s for d in WINDOWS for s in d['Statement']]
PILOT = policy('Pilot')


def matching(action, arn, grants=GRANTS):
    return [s['Condition'] for s in grants if action in many(s['Action'])
            and any(fnmatch.fnmatchcase(arn, r) for r in many(s['Resource']))]


class ExternalWindowTests(unittest.TestCase):
    def test_limits_and_expiration(self):
        def size(doc):
            return len(json.dumps(doc, separators=(',', ':')))
        preflight = json.loads((ROOT / 'preflight-only.json').read_text())
        self.assertLessEqual(size(PILOT) + size(preflight), 5120)
        for d in WINDOWS:
            self.assertLessEqual(size(d), 6144)
            self.assertEqual(len({s['Sid'] for s in d['Statement']}), len(d['Statement']))
        for s in GRANTS:
            c = s['Condition']
            self.assertEqual(c['DateLessThan'], {'aws:CurrentTime': EXPIRY})
            self.assertEqual(s['Effect'], 'Allow')
            for a in many(s['Action']):
                self.assertNotIn('*', a)
                if not a.startswith(('cloudformation:', 's3:')):
                    self.assertEqual(c['StringEquals']['aws:CalledViaFirst'], VIA)
                if not a.startswith('iam:'):
                    self.assertEqual(c['StringEquals']['aws:RequestedRegion'], REGION)

    def test_stack_and_mfa(self):
        for verb in ('DescribeEvents', 'DescribeStacks', 'CreateStack', 'CreateChangeSet',
                     'ExecuteChangeSet', 'DeleteChangeSet'):
            a = 'cloudformation:' + verb
            c, = matching(a, STACK)
            self.assertEqual(c['Bool']['aws:MultiFactorAuthPresent'], 'true')
            for other in ('fogchain-pilot', 'fogchain-foundation', 'fogchain-pilot-api-ab'):
                self.assertFalse(matching(a, CF + 'stack/' + other + '/id'))
        self.assertTrue(matching('cloudformation:DescribeEvents', CF + 'changeSet/fogchain-pilot-retry/id'))
        self.assertTrue(matching('cloudformation:CreateChangeSet',
                                 f'arn:aws:cloudformation:{REGION}:aws:transform/Serverless-2016-10-31'))
        self.assertFalse(matching('cloudformation:DeleteStack', STACK))

    def test_runtime_and_invoke(self):
        for a in ('iam:CreateRole', 'iam:PutRolePolicy', 'iam:PassRole'):
            c, = matching(a, ROLE)
            self.assertEqual(c['StringEquals']['iam:PassedToService' if a == 'iam:PassRole'
                             else 'iam:PermissionsBoundary'], 'lambda.amazonaws.com' if a == 'iam:PassRole' else LIMIT)
            self.assertFalse(matching(a, ROLE.replace('-api-', '-')))
            self.assertFalse(matching(a, ROLE.replace(ACCOUNT, '000000000000')))
        c, = matching('lambda:AddPermission', f'arn:aws:lambda:{REGION}:{ACCOUNT}:function:fogchain-pilot')
        self.assertEqual(c['StringEquals']['lambda:Principal'], 'apigateway.amazonaws.com')
        for a in ('iam:PutRolePermissionsBoundary', 'iam:DeleteRolePermissionsBoundary', 'iam:AttachRolePolicy'):
            self.assertFalse(matching(a, ROLE))

    def test_pool_and_gateway_tags(self):
        self.assertTrue(matching('cognito-idp:TagResource', POOL + '*'))
        self.assertFalse(matching('cognito-idp:TagResource', POOL.replace(REGION, 'us-east-1') + '*'))
        for verb in ('UntagResource', 'DeleteUserPool', 'ListTagsForResource'):
            self.assertFalse(matching('cognito-idp:' + verb, POOL + '*'))
            self.assertTrue(matching('cognito-idp:' + verb, POOL + REGION + '_ab01'))
        c, = matching('apigateway:POST', API)
        self.assertEqual(c['StringEquals']['apigateway:Request/ApiName'], 'fogchain-pilot')
        for path in ('/ab123', '/ab123/stages/$default'):
            c, = matching('apigateway:PATCH', API + path)
            self.assertEqual(c['ForAnyValue:StringLike']['aws:TagKeys'], 'aws:cloudformation:*')
            tag = API[:-4] + 'tags/' + quote(API + path, safe='')
            for verb in ('GET', 'PUT', 'DELETE'):
                self.assertTrue(matching('apigateway:' + verb, tag))

    def test_only_http_api_tag_namespace(self):
        base = API[:-4] + 'tags/'
        for api in (API + '/xyz', API + '/xyz/stages/$default'):
            for encode in (lambda x: x, lambda x: quote(x, safe=''),
                           lambda x: quote(x, safe=':').replace('%2F', '%2f')):
                for verb in ('GET', 'PUT', 'DELETE'):
                    action = 'apigateway:' + verb
                    self.assertTrue(matching(action, base + encode(api)))
                    for wrong in (api.replace('/apis/', '/restapis/'), api.replace(REGION, 'us-east-1')):
                        self.assertFalse(matching(action, base + encode(wrong)))

    def test_template_upload_survives_hosting_removal(self):
        base = 'arn:aws:s3:::cf-templates-18u7rbv0s1yg4-ap-south-1'
        for action in ('s3:ListBucket', 's3:GetBucketLocation', 's3:GetObject', 's3:PutObject'):
            target = base + '/template.yaml' if action.endswith('Object') else base
            c, = matching(action, target)
            if action == 's3:PutObject':
                self.assertEqual(c['Bool']['aws:MultiFactorAuthPresent'], 'true')
            self.assertFalse(matching(action, target.replace('18u7rbv0s1yg4', 'other')))

    def test_private_staging_only(self):
        for s in GRANTS + PILOT['Statement']:
            for a in many(s['Action']):
                self.assertFalse(a.startswith(('dynamodb:', 'cloudfront:', 'budgets:')))
                if a.startswith('s3:'):
                    self.assertIn(a, {'s3:ListBucket', 's3:GetBucketLocation', 's3:GetObject', 's3:PutObject'})
                    self.assertIn(s['Resource'], {'arn:aws:s3:::cf-templates-18u7rbv0s1yg4-ap-south-1' + suffix
                                                 for suffix in ('', '/*')})
                    self.assertEqual(s['Condition']['StringEquals']['s3:ResourceAccount'], ACCOUNT)
                    self.assertEqual(s['Condition']['Bool']['aws:SecureTransport'], 'true')
        self.assertFalse(matching('s3:PutObject', f'arn:aws:s3:::fogchain-pilot-{ACCOUNT}-{REGION}/site/index.html'))

    def test_read_only_release(self):
        for s in PILOT['Statement']:
            expected = 'us-east-1' if s['Sid'] == 'CheckFreePlan' else REGION
            self.assertEqual(s['Condition']['StringEquals']['aws:RequestedRegion'], expected)
        actions = {a for s in PILOT['Statement'] for a in many(s['Action'])}
        self.assertEqual(actions, {'freetier:GetAccountPlanState', 'lambda:GetAccountSettings',
                                   'cloudformation:DescribeStacks', 'lambda:GetFunctionConfiguration',
                                   'ecr:DescribeImages', 'ecr:BatchGetImage', 'ecr:GetRepositoryPolicy'})
        s, = [s for s in PILOT['Statement'] if s['Sid'] == 'ReadReleaseOutputs']
        self.assertEqual(set(s['Resource']), {CF + 'stack/fogchain-pilot-api/*', CF + 'stack/fogchain-foundation/*'})

    def test_resource_audit_actions(self):
        with (DIR / 'audit.csv').open(newline='') as f:
            rows = list(csv.reader(f))[1:]
        self.assertEqual(len({r[0] for r in rows}), 22)
        actions = {a for s in GRANTS for a in many(s['Action'])}
        for name, typ, create, read, cleanup, tags, _ in rows:
            self.assertFalse(typ.startswith(('AWS::S3', 'AWS::DynamoDB', 'AWS::CloudFront')))
            for column in (create, read, cleanup, tags):
                self.assertFalse(set(column.split(' | ')) - actions - {'-'}, name)
            self.assertNotEqual(cleanup, '-', name)
