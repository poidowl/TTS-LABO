import Lake
open Lake DSL

package «glassbox_dsp_proofs» where
  version := v!"0.7.0"

@[default_target]
lean_lib «GlassBoxCoreZeroDep» where
  roots := #[`GlassBoxCoreZeroDep]
