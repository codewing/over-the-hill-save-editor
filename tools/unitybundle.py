"""Minimal UnityFS bundle reader (LZ4 / uncompressed blocks), pure Python."""
import struct


def lz4_block(src, usize=None):
    dst = bytearray()
    i = 0
    n = len(src)
    while i < n:
        t = src[i]; i += 1
        ll = t >> 4
        if ll == 15:
            while True:
                b = src[i]; i += 1; ll += b
                if b != 255:
                    break
        dst += src[i:i + ll]; i += ll
        if i >= n:
            break
        off = src[i] | (src[i + 1] << 8); i += 2
        ml = t & 15
        if ml == 15:
            while True:
                b = src[i]; i += 1; ml += b
                if b != 255:
                    break
        ml += 4
        s = len(dst) - off
        if off >= ml:
            dst += dst[s:s + ml]
        else:
            for k in range(ml):
                dst.append(dst[s + k])
    return bytes(dst)


def _cstr(f):
    b = b''
    while (c := f.read(1)) != b'\0':
        b += c
    return b.decode()


class Bundle:
    def __init__(self, path):
        f = self.f = open(path, 'rb')
        _cstr(f)
        ver = struct.unpack('>I', f.read(4))[0]
        _cstr(f); _cstr(f)
        size, csz, usz, flags = struct.unpack('>qIII', f.read(20))
        if ver >= 7:
            f.seek((f.tell() + 15) // 16 * 16)
        if flags & 0x80:
            raise ValueError('block info at end of file is not supported')
        binfo = f.read(csz)
        if flags & 0x3f in (2, 3):
            binfo = lz4_block(binfo, usz)
        p = 16
        nb = struct.unpack('>i', binfo[p:p + 4])[0]; p += 4
        blocks = []
        for _ in range(nb):
            blocks.append(struct.unpack('>IIH', binfo[p:p + 10])); p += 10
        nn = struct.unpack('>i', binfo[p:p + 4])[0]; p += 4
        self.nodes = []
        for _ in range(nn):
            off, sz, fl = struct.unpack('>qqI', binfo[p:p + 20]); p += 20
            e = binfo.index(b'\0', p)
            self.nodes.append((off, sz, binfo[p:e].decode())); p = e + 1
        if flags & 0x200:
            f.seek((f.tell() + 15) // 16 * 16)
        pos = 0
        fpos = f.tell()
        self.blocks = []
        for u, c, fl in blocks:
            self.blocks.append((pos, u, fpos, c, fl))
            pos += u; fpos += c

    def read_node(self, name):
        off, sz, _ = next(n for n in self.nodes if n[2] == name)
        return self._read(off, sz)

    def read_range(self, name, start, size):
        """Read `size` bytes at `start` inside node `name` (e.g. a texture in a .resS file)."""
        off, sz, _ = next(n for n in self.nodes if n[2] == name)
        return self._read(off + start, min(size, sz - start))

    def _read(self, off, sz):
        out = bytearray()
        for p, u, fp, c, fl in self.blocks:
            if p + u <= off or p >= off + sz:
                continue
            self.f.seek(fp)
            d = self.f.read(c)
            if fl & 0x3f in (2, 3):
                d = lz4_block(d, u)
            s = max(off, p); e = min(off + sz, p + u)
            out += d[s - p:e - p]
        return bytes(out)
