import Lean

/-! Summit Bake 02 timing/layout model. Not a proof of the JS implementation. -/
namespace SummitFormal

def sampleRate : Nat := 48000
def samplesPerFrame : Nat := sampleRate / 100
def sampleCount (frames : Nat) : Nat := frames * samplesPerFrame
def dataSize (frames : Nat) : Nat := sampleCount frames * 2
def riffSize (frames : Nat) : Nat := 36 + dataSize frames
def fileSize (frames : Nat) : Nat := 44 + dataSize frames
def frameStart (frame : Nat) : Nat := 44 + dataSize frame

theorem tenMsHop : samplesPerFrame = 480 := by decide

theorem framePayloadBytes (frames : Nat) : dataSize frames = 960 * frames := by
  simp only [dataSize, sampleCount, tenMsHop]
  omega

theorem riffCountsAllBytesAfterFirstEight (frames : Nat) :
    riffSize frames + 8 = fileSize frames := by
  unfold riffSize fileSize
  omega

/-- Frame i owns [frameStart i, frameStart (i + 1)); each interval is 960 bytes. -/
theorem frameStride (i : Nat) : frameStart (i + 1) = frameStart i + 960 := by
  simp only [frameStart, framePayloadBytes]
  omega

/-- The half-open end offset of the last frame is the end of the file. -/
theorem frameEnd (frames : Nat) : frameStart frames = fileSize frames := rfl

/-- This checks representability of RIFF size fields, not available runtime memory. -/
theorem riffFitsU32Exactly (frames : Nat) :
    riffSize frames ≤ 4294967295 ↔ frames ≤ 4473924 := by
  simp only [riffSize, framePayloadBytes]
  omega

end SummitFormal
