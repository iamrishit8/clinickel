import qrcode from 'qrcode-generator';

/** The squares of a QR code, row by row: true is dark. Recovers from about 15% damage. */
export function qrModules(value: string): boolean[][] {
  const qr = qrcode(0, 'M');
  qr.addData(value);
  qr.make();
  const count = qr.getModuleCount();
  return Array.from({ length: count }, (_row, y) =>
    Array.from({ length: count }, (_cell, x) => qr.isDark(y, x)),
  );
}
