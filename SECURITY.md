# Security

Found a way this extension could leak data, fill the wrong field in a harmful way, or run unwanted code?
Please open a GitHub issue titled "Security: ..." without posting anything private (never paste real addresses
or credentials). If you need to share details privately, say so in the issue and the maintainer will arrange it.

By design the extension has no network access and no host permissions; `python tools/package.py` refuses to
build if that changes.
