"""Write the deterministic CUR 2.0 demo export; the generator lives in ``curviz.demo``.

Usage::

    uv run python scripts/make_demo_data.py /tmp/curviz-demo [--scale N]

``uv run curviz --demo`` does the same into the cache folder and opens the page.
"""

import sys

from curviz.demo import main

if __name__ == "__main__":
    sys.exit(main())
