import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { extractText } from '@/modules/files/extract';
import { safeFileName, sniff } from '@/modules/files/sniff';
import { sampleDocx, samplePdf, samplePng, samplePptx, sampleXlsx } from '../scripts/sample-files';
import { withDownload } from '@/modules/files/storage';

const text = (s: string) => new TextEncoder().encode(s);

describe('file type detection (DMS-FR-008)', () => {
  it('detects allowed types from the content and requires a matching extension', () => {
    expect(sniff(samplePdf('SOP', ['Isi']), 'sop.pdf')).toBe('pdf');
    expect(sniff(sampleDocx('Kontrak', ['Isi']), 'Kontrak.DOCX')).toBe('docx');
    expect(sniff(sampleXlsx([['a', 1]]), 'data.xlsx')).toBe('xlsx');
    expect(sniff(samplePptx(['Slide']), 'deck.pptx')).toBe('pptx');
    expect(sniff(samplePng(), 'logo.png')).toBe('png');
    expect(sniff(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]), 'foto.jpeg')).toBe('jpg');
    expect(sniff(text('kode;nama\n1;Gudang'), 'data.csv')).toBe('csv');
    expect(sniff(text('Catatan rapat'), 'catatan.txt')).toBe('txt');
  });
  it('rejects mismatches, unknown containers, binaries and executables', () => {
    expect(sniff(samplePdf('x', []), 'x.docx')).toBeNull(); // content is a PDF
    expect(sniff(text('<html><script>alert(1)</script>'), 'x.html')).toBeNull();
    expect(sniff(text('%PDF'), 'x.txt')).toBe('txt'); // just text that starts like a PDF header, not a PDF
    expect(sniff(zipSync({ 'a.txt': strToU8('x') }), 'x.docx')).toBeNull(); // ZIP without OOXML parts
    expect(sniff(Uint8Array.from([0x4d, 0x5a, 0x90, 0x00, 0x03]), 'setup.txt')).toBeNull(); // MZ executable with NUL bytes
    expect(sniff(new Uint8Array(), 'kosong.txt')).toBeNull();
    expect(sniff(Uint8Array.from([0xc3, 0x28]), 'bad.txt')).toBeNull(); // invalid UTF-8
  });
  it('builds safe storage names', () => {
    expect(safeFileName('Perjanjian Distribusi (Final) – Revisi.PDF')).toBe('Perjanjian-Distribusi-Final-Revisi.pdf');
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('日本語.docx')).toBe('dokumen.docx');
  });
});

describe('text extraction (DMS-FR-014)', () => {
  it('reads PDF, DOCX, XLSX, PPTX, TXT and CSV; images have no text', async () => {
    expect((await extractText('pdf', samplePdf('SOP Penerimaan Barang', ['Barang diperiksa oleh petugas gudang (Jakarta).'])))?.content)
      .toMatch(/SOP Penerimaan Barang[\s\S]*Barang diperiksa oleh petugas gudang \(Jakarta\)\./);
    expect((await extractText('docx', sampleDocx('Perjanjian Kerja Sama', ['Pasal 1 & 2: <ruang lingkup>', 'Masa garansi 12 bulan.'])))?.content)
      .toBe('Perjanjian Kerja Sama\nPasal 1 & 2: <ruang lingkup>\nMasa garansi 12 bulan.');
    expect((await extractText('xlsx', sampleXlsx([['Kode', 'Nama', 'Stok'], ['B-01', 'Beras', 120]])))?.content).toBe('Kode\tNama\tStok\nB-01\tBeras\t120');
    expect((await extractText('pptx', samplePptx(['Rapat Q1\nTarget naik', 'Penutup'])))?.content).toBe('Rapat Q1\nTarget naik\n\nPenutup');
    expect((await extractText('txt', text('﻿baris satu\r\nbaris dua')))?.content).toBe('baris satu\nbaris dua');
    expect(await extractText('png', samplePng())).toBeNull();
    expect(await extractText('pdf', text('%PDF-rusak'))).toBeNull(); // unreadable: stored without text, no throw
  });
  it('caps very long text', async () => {
    const r = await extractText('txt', text('a'.repeat(1_000_100)));
    expect(r).toMatchObject({ truncated: true });
    expect(r!.content).toHaveLength(1_000_000);
  });
});

describe('Blob download links (DMS-FR-013)', () => {
  it('asks Blob for an attachment and keeps the signature', () => {
    const url = withDownload('https://store.private.blob.vercel-storage.com/t/v/a.pdf?vercel-blob-signature=abc&vercel-blob-valid-until=1');
    const u = new URL(url);
    expect(u.searchParams.get('download')).toBe('1');
    expect(u.searchParams.get('vercel-blob-signature')).toBe('abc');
    expect(u.pathname).toBe('/t/v/a.pdf');
  });
});
