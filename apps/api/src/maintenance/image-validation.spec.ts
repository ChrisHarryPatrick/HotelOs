import { detectImageType } from './image-validation';
import { BadRequestException } from '@nestjs/common';
import { MaintenancePhotosService } from './maintenance-photos.service';

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);
const file = (buffer: Buffer, extra: any = {}) => ({ buffer, size: buffer.length, originalname: 'x.jpg', mimetype: 'image/jpeg', ...extra });

describe('detectImageType', () => {
  it('recognises JPEG, PNG and WebP by content', () => {
    expect(detectImageType(jpeg)).toBe('image/jpeg');
    expect(detectImageType(png)).toBe('image/png');
    expect(detectImageType(webp)).toBe('image/webp');
  });
  it('refuses scripts, html, svg and gifs even when they are named like pictures', () => {
    for (const text of ['<script>alert(1)</script>', '<!DOCTYPE html><html>', '<svg xmlns="http://www.w3.org/2000/svg"/>', 'GIF89a....']) {
      expect(detectImageType(Buffer.from(text))).toBeNull();
    }
    expect(detectImageType(Buffer.alloc(0))).toBeNull();
  });
});

describe('MaintenancePhotosService.check', () => {
  const svc = new MaintenancePhotosService({} as any);
  it('passes real pictures and ignores the claimed type', () => {
    const [a] = svc.check([file(png, { mimetype: 'text/html', originalname: 'a.html' })]);
    expect(a.mimeType).toBe('image/png');
  });
  it('rejects a renamed non-image', () => {
    expect(() => svc.check([file(Buffer.from('<html></html>'))])).toThrow(BadRequestException);
  });
  it('rejects too many, empty and oversized files', () => {
    expect(() => svc.check(Array.from({ length: 6 }, () => file(jpeg)))).toThrow(/up to 5/);
    expect(() => svc.check([file(Buffer.alloc(0))])).toThrow(/empty/);
    expect(() => svc.check([file(jpeg, { size: 9 * 1024 * 1024 })])).toThrow(/larger/);
  });
  it('accepts no files at all', () => expect(svc.check(undefined)).toEqual([]));
});
