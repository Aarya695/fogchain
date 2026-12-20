"""Offline checks for the exact ECR manifest and configuration pins."""
import hashlib
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch


class ReleaseDigestTest(unittest.TestCase):
    def test_manifest_and_config_have_distinct_pins(self):
        with patch("sys.path", [str(Path(__file__).resolve().parents[1] / "deploy"), *sys.path]):
            import release

        config = "sha256:" + "a" * 64
        raw = json.dumps({"config": {"digest": config}})
        digest = "sha256:" + hashlib.sha256(raw.encode()).hexdigest()
        image = {"imageManifest": raw, "imageId": {"imageDigest": digest}}
        with patch.object(release, "aws", return_value={"images": [image]}), \
                patch.object(release, "IMAGE_ID", digest), \
                patch.object(release, "IMAGE_CONFIG", config), patch("builtins.print"):
            release.verify_digest()
            with patch.object(release, "IMAGE_CONFIG", digest), self.assertRaises(SystemExit):
                release.verify_digest()
            with patch.dict(image, imageManifest=raw + " "), self.assertRaises(SystemExit):
                release.verify_digest()
            with patch.dict(image["imageId"], imageDigest=config), self.assertRaises(SystemExit):
                release.verify_digest()
