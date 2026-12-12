import unittest
import struct
import numpy as np

from study import k, edit, project
from weight import directions, inspect


class Flight(unittest.TestCase):
    def test_shape(self):
        vec = directions()
        np.testing.assert_allclose(vec @ vec.T, np.eye(2), atol=1e-12)
        np.testing.assert_allclose(vec.sum(1), 0, atol=1e-12)
        t = np.arange(100)[:,None]
        signal = np.sin(2*np.pi*t*.05)*vec[0] + np.cos(2*np.pi*t*.19)*vec[1]
        np.testing.assert_allclose(project(signal,vec), signal, atol=1e-12)
        m = np.zeros((100,52),'u1')
        m[:,1] = 25
        m[50:55,1] = 0
        m[:,4:32] = np.rint(125 + signal*50)
        raw = struct.pack('<4sHIIH', b'KOE1',1,24000,24000,240)+m.tobytes()
        d = k.parse_koe_bytes(raw)
        self.assertEqual(edit(raw,d),raw)
        self.assertNotEqual(edit(raw,d,slow=True),raw)
        stats, out = inspect(raw,True)
        self.assertGreater(stats['share_pct'],99)
        self.assertEqual(out[:16],raw[:16])
        y = np.frombuffer(out,'u1',offset=16).reshape(100,52)
        np.testing.assert_array_equal(y[50:55],m[50:55])
        np.testing.assert_array_equal(y[:,:4],m[:,:4])
        np.testing.assert_array_equal(y[:,32:],m[:,32:])
        self.assertFalse(np.array_equal(y,m))


if __name__ == '__main__':
    unittest.main()
