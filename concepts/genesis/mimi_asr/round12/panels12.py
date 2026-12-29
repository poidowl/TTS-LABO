"""Audio only. Preserve the R10 and R11 recordings and scoring protocol."""

from listen12 import HERE, Reader12
from panels10 import main

if __name__ == "__main__":
    main(Reader12, HERE / "freeze.json", "pred12")
