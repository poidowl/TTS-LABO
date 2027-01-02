mod kana;
mod voice;

use std::cell::RefCell;

struct State {
    pcm: Vec<f32>,
    koe: Vec<u8>,
    err: Vec<u8>,
}

thread_local! {
    static STATE: RefCell<State> = const {
        RefCell::new(State { pcm: Vec::new(), koe: Vec::new(), err: Vec::new() })
    };
}

#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

#[no_mangle]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    drop(Vec::from_raw_parts(ptr, 0, len));
}

#[no_mangle]
pub unsafe extern "C" fn synth(ptr: *const u8, len: usize, rate: f64) -> i32 {
    let bytes = std::slice::from_raw_parts(ptr, len);
    let text = match std::str::from_utf8(bytes) {
        Ok(s) => s,
        Err(e) => {
            STATE.with(|s| s.borrow_mut().err = e.to_string().into_bytes());
            return -1;
        }
    };
    match voice::synth(text, rate) {
        Ok((rows, y)) => {
            STATE.with(|s| {
                let mut st = s.borrow_mut();
                st.err.clear();
                st.pcm = y;
                st.koe.clear();
                st.koe.reserve(16 + rows.len() * 52);
                st.koe.extend_from_slice(b"KOE1");
                st.koe.extend_from_slice(&1u16.to_le_bytes());
                st.koe.extend_from_slice(&24000u32.to_le_bytes());
                st.koe.extend_from_slice(&(rows.len() as u32 * 240).to_le_bytes());
                st.koe.extend_from_slice(&240u16.to_le_bytes());
                for r in rows {
                    st.koe.extend_from_slice(&r);
                }
            });
            0
        }
        Err(msg) => {
            STATE.with(|s| s.borrow_mut().err = msg.into_bytes());
            -1
        }
    }
}

#[no_mangle] pub extern "C" fn pcm_ptr() -> *const f32 { STATE.with(|s| s.borrow().pcm.as_ptr()) }
#[no_mangle] pub extern "C" fn pcm_len() -> usize { STATE.with(|s| s.borrow().pcm.len()) }
#[no_mangle] pub extern "C" fn koe_ptr() -> *const u8 { STATE.with(|s| s.borrow().koe.as_ptr()) }
#[no_mangle] pub extern "C" fn koe_len() -> usize { STATE.with(|s| s.borrow().koe.len()) }
#[no_mangle] pub extern "C" fn err_ptr() -> *const u8 { STATE.with(|s| s.borrow().err.as_ptr()) }
#[no_mangle] pub extern "C" fn err_len() -> usize { STATE.with(|s| s.borrow().err.len()) }
