import numpy as np
from stability import audit

def test_paired():
    x = np.zeros((2,3,60))
    x[0,:,:10] = 10
    x[1,:,::2] = 1
    x[:,:,25] = np.nan
    mask = np.arange(60)!=25
    rows = list(audit(np.arange(60)*5,x,mask))
    assert len(rows)==25*3
    assert rows[0][:5]==(0,180,24,1,2)
    assert rows[0][-2:]==(-9,1)
    assert rows[-1][-1]==-9

if __name__=='__main__':
    test_paired()
