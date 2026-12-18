"""Build the FogChain image from a small Linux context, then serve it locally."""

import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / ".aws-sam" / "build"


def build() -> None:
    # SAM's Docker client may walk ignored trees. Keep the Windows mount,
    # browser dependencies and local databases out of its context altogether.
    with tempfile.TemporaryDirectory(prefix="fogchain-sam-", dir="/tmp") as temp:
        stage = Path(temp)
        for name in ("template.yaml", "Dockerfile", "requirements.txt", ".dockerignore"):
            shutil.copy2(ROOT / name, stage / name)
        shutil.copytree(
            ROOT / "src",
            stage / "src",
            ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "*.pyo"),
        )
        subprocess.run(
            ["sam", "build", "--template-file", str(stage / "template.yaml"),
             "--build-dir", str(BUILD)],
            cwd=ROOT,
            check=True,
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build-only", action="store_true")
    parser.add_argument("--origin", default="http://127.0.0.1:5173",
                        choices=["http://127.0.0.1:5173", "http://localhost:5173"])
    args = parser.parse_args()
    os.environ.setdefault("SAM_CLI_TELEMETRY", "0")
    os.environ.setdefault("AWS_EC2_METADATA_DISABLED", "true")
    build()
    if not args.build_only:
        os.chdir(ROOT)
        os.execlp(
            "sam", "sam", "local", "start-api", "--template", str(BUILD / "template.yaml"),
            "--env-vars", "events/local-env.json", "--warm-containers", "EAGER",
            "--host", "127.0.0.1", "--port", "3000", "--skip-pull-image",
            "--parameter-overrides", "FrontendOrigin=" + args.origin,
            "CognitoJwtIssuer=https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_local",
            "CognitoJwtAudience=fogchain-local-client",
        )


if __name__ == "__main__":
    main()
