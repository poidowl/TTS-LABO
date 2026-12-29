"""Run the locked R11 comparisons on audio only. See README for private paths."""

from listen11 import HERE, Reader11
from panels10 import main

if __name__ == "__main__":
    main(Reader11, HERE / "freeze.json", "pred11")
