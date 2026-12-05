/**
 * QR Code Generator — Client-side (for guest view fallback)
 * Lightweight implementation using canvas.
 * For production, server-side generation via `qrcode` package is preferred.
 */

// QR Code algorithm (simplified, based on qrcode.js logic)
// This is a minimal implementation for generating QR codes on canvas

const QR_MODE = {
  NUMBER: 1 << 0,
  ALPHA_NUM: 1 << 1,
  BYTE: 1 << 2,
  KANJI: 1 << 3
};

const QR_ERROR_CORRECTION = {
  L: 1,
  M: 0,
  Q: 3,
  H: 2
};

const QR_PATTERN_POSITION_TABLE = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
  [6, 26, 50, 74],
  [6, 30, 54, 78],
  [6, 30, 56, 82],
  [6, 30, 58, 86],
  [6, 34, 62, 90],
  [6, 28, 50, 72, 94],
  [6, 26, 50, 74, 98],
  [6, 30, 54, 78, 102],
  [6, 28, 54, 80, 106],
  [6, 32, 58, 84, 110],
  [6, 30, 58, 86, 114],
  [6, 34, 62, 90, 118],
  [6, 26, 50, 74, 98, 122],
  [6, 30, 54, 78, 102, 126],
  [6, 26, 52, 78, 104, 130],
  [6, 30, 56, 82, 108, 134],
  [6, 34, 60, 86, 112, 138],
  [6, 30, 58, 86, 114, 142],
  [6, 34, 62, 90, 118, 146],
  [6, 30, 54, 78, 102, 126, 150],
  [6, 24, 50, 76, 102, 128, 154],
  [6, 28, 54, 80, 106, 132, 158],
  [6, 32, 58, 84, 110, 136, 162],
  [6, 26, 54, 82, 110, 138, 166],
  [6, 30, 58, 86, 114, 142, 170]
];

const QR_TYPE_INFO_TABLE = [
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1],
  [1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0],
  [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0],
  [1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0],
  [1, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1],
  [1, 1, 0, 1, 0, 0, 0, 1, 1, 0, 0, 0, 1, 1, 1],
  [1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0]
];

// Simplified QR Code class for canvas rendering
export class QRCodeGenerator {
  constructor() {
    this.modules = null;
    this.moduleCount = 0;
    this.dataCache = null;
    this.version = 0;
    this.errorCorrectionLevel = QR_ERROR_CORRECTION.M;
  }

  // Main entry point: generate QR code on canvas
  static generate(text, canvas, options = {}) {
    const generator = new QRCodeGenerator();
    generator.version = options.version || 0;
    generator.errorCorrectionLevel = options.errorCorrectionLevel || QR_ERROR_CORRECTION.M;
    generator.makeCode(text);
    return generator.renderToCanvas(canvas, options);
  }

  makeCode(text) {
    this.dataCache = this.createData(text);
    this.makeImpl(false, this.getBestMaskPattern());
  }

  makeImpl(test, maskPattern) {
    this.moduleCount = this.version * 4 + 17;

    if (test) {
      this.modules = new Array(this.moduleCount);
      for (let i = 0; i < this.moduleCount; i++) {
        this.modules[i] = new Array(this.moduleCount);
      }
    }

    this.setupPositionProbePattern(0, 0);
    this.setupPositionProbePattern(this.moduleCount - 7, 0);
    this.setupPositionProbePattern(0, this.moduleCount - 7);
    this.setupPositionAdjustPattern();
    this.setupTimingPattern();
    this.setupTypeInfo(test, maskPattern);

    if (this.version >= 7) {
      this.setupTypeNumber(test);
    }

    if (this.dataCache == null) {
      this.dataCache = this.createData('');
    }

    this.mapData(this.dataCache, maskPattern);
  }

  getBestMaskPattern() {
    let minLostPoint = 0;
    let pattern = 0;

    for (let i = 0; i < 8; i++) {
      this.makeImpl(true, i);
      const lostPoint = this.getLostPoint();

      if (i === 0 || minLostPoint > lostPoint) {
        minLostPoint = lostPoint;
        pattern = i;
      }
    }

    return pattern;
  }

  createData(text) {
    // Simplified: just encode as byte mode
    const buffer = [];
    for (let i = 0; i < text.length; i++) {
      buffer.push(text.charCodeAt(i));
    }
    return buffer;
  }

  mapData(data, maskPattern) {
    let inc = -1;
    let row = this.moduleCount - 1;
    let bitIndex = 7;
    let byteIndex = 0;

    const maskFunc = this.getMaskFunction(maskPattern);

    for (let col = this.moduleCount - 1; col > 0; col -= 2) {
      if (col === 6) col--;

      while (true) {
        for (let c = 0; c < 2; c++) {
          if (this.modules[row][col - c] == null) {
            let dark = false;

            if (byteIndex < data.length) {
              dark = ((data[byteIndex] >>> bitIndex) & 1) === 1;
            }

            if (maskFunc(row, col - c)) {
              dark = !dark;
            }

            this.modules[row][col - c] = dark;
            bitIndex--;

            if (bitIndex === -1) {
              byteIndex++;
              bitIndex = 7;
            }
          }
        }

        row += inc;

        if (row < 0 || this.moduleCount <= row) {
          row -= inc;
          inc = -inc;
          break;
        }
      }
    }
  }

  getMaskFunction(maskPattern) {
    switch (maskPattern) {
      case 0: return (row, col) => (row + col) % 2 === 0;
      case 1: return (row, col) => row % 2 === 0;
      case 2: return (row, col) => col % 3 === 0;
      case 3: return (row, col) => (row + col) % 3 === 0;
      case 4: return (row, col) => (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
      case 5: return (row, col) => (row * col) % 2 + (row * col) % 3 === 0;
      case 6: return (row, col) => ((row * col) % 2 + (row * col) % 3) % 2 === 0;
      case 7: return (row, col) => ((row * col) % 3 + (row + col) % 2) % 2 === 0;
      default: return () => false;
    }
  }

  setupPositionProbePattern(row, col) {
    for (let r = -1; r <= 7; r++) {
      if (row + r < 0 || this.moduleCount <= row + r) continue;
      for (let c = -1; c <= 7; c++) {
        if (col + c < 0 || this.moduleCount <= col + c) continue;

        if ((r >= 0 && r <= 6 && (c === 0 || c === 6)) ||
            (c >= 0 && c <= 6 && (r === 0 || r === 6)) ||
            (r >= 2 && r <= 4 && c >= 2 && c <= 4)) {
          this.modules[row + r][col + c] = true;
        } else {
          this.modules[row + r][col + c] = false;
        }
      }
    }
  }

  setupPositionAdjustPattern() {
    const pos = QR_PATTERN_POSITION_TABLE[this.version];

    for (let i = 0; i < pos.length; i++) {
      for (let j = 0; j < pos.length; j++) {
        const row = pos[i];
        const col = pos[j];

        if (this.modules[row][col] != null) continue;

        for (let r = -2; r <= 2; r++) {
          for (let c = -2; c <= 2; c++) {
            if (r === -2 || r === 2 || c === -2 || c === 2 || (r === 0 && c === 0)) {
              this.modules[row + r][col + c] = true;
            } else {
              this.modules[row + r][col + c] = false;
            }
          }
        }
      }
    }
  }

  setupTimingPattern() {
    for (let r = 8; r < this.moduleCount - 8; r++) {
      if (this.modules[r][6] != null) continue;
      this.modules[r][6] = r % 2 === 0;
    }

    for (let c = 8; c < this.moduleCount - 8; c++) {
      if (this.modules[6][c] != null) continue;
      this.modules[6][c] = c % 2 === 0;
    }
  }

  setupTypeInfo(test, maskPattern) {
    const data = (this.errorCorrectionLevel << 3) | maskPattern;
    const bits = this.getBCHTypeInfo(data);

    for (let i = 0; i < 15; i++) {
      const mod = (bits >> i) & 1;

      if (i < 6) {
        this.modules[i][8] = mod === 1;
      } else if (i < 8) {
        this.modules[i + 1][8] = mod === 1;
      } else {
        this.modules[this.moduleCount - 15 + i][8] = mod === 1;
      }
    }

    for (let i = 0; i < 15; i++) {
      const mod = (bits >> i) & 1;

      if (i < 8) {
        this.modules[8][this.moduleCount - i - 1] = mod === 1;
      } else if (i < 9) {
        this.modules[8][15 - i - 1 + 1] = mod === 1;
      } else {
        this.modules[8][15 - i - 1] = mod === 1;
      }
    }

    this.modules[this.moduleCount - 8][8] = true;
  }

  setupTypeNumber(test) {
    const bits = this.getBCHTypeNumber(this.version);

    for (let i = 0; i < 18; i++) {
      const mod = (bits >> i) & 1;
      this.modules[Math.floor(i / 3)][i % 3 + this.moduleCount - 8 - 3] = mod === 1;
      this.modules[i % 3 + this.moduleCount - 8 - 3][Math.floor(i / 3)] = mod === 1;
    }
  }

  getBCHTypeInfo(data) {
    let d = data << 10;
    while (this.getBCHDigit(d) - this.getBCHDigit(QR_TYPE_INFO_TABLE[0][0]) >= 0) {
      d ^= (QR_TYPE_INFO_TABLE[0][0] << (this.getBCHDigit(d) - this.getBCHDigit(QR_TYPE_INFO_TABLE[0][0])));
    }
    return ((data << 10) | d) ^ QR_TYPE_INFO_TABLE[1][0];
  }

  getBCHTypeNumber(data) {
    let d = data << 12;
    while (this.getBCHDigit(d) - this.getBCHDigit(0x1f25) >= 0) {
      d ^= (0x1f25 << (this.getBCHDigit(d) - this.getBCHDigit(0x1f25)));
    }
    return (data << 12) | d;
  }

  getBCHDigit(data) {
    let digit = 0;
    while (data !== 0) {
      digit++;
      data >>>= 1;
    }
    return digit;
  }

  getLostPoint() {
    let lostPoint = 0;

    // LEVEL 1: Same color in a row
    for (let row = 0; row < this.moduleCount; row++) {
      let sameCount = 0;
      let prev = null;
      for (let col = 0; col < this.moduleCount; col++) {
        const current = this.modules[row][col];
        if (current === prev) {
          sameCount++;
        } else {
          if (sameCount >= 5) lostPoint += 3 + (sameCount - 5);
          sameCount = 1;
          prev = current;
        }
      }
      if (sameCount >= 5) lostPoint += 3 + (sameCount - 5);
    }

    for (let col = 0; col < this.moduleCount; col++) {
      let sameCount = 0;
      let prev = null;
      for (let row = 0; row < this.moduleCount; row++) {
        const current = this.modules[row][col];
        if (current === prev) {
          sameCount++;
        } else {
          if (sameCount >= 5) lostPoint += 3 + (sameCount - 5);
          sameCount = 1;
          prev = current;
        }
      }
      if (sameCount >= 5) lostPoint += 3 + (sameCount - 5);
    }

    // LEVEL 2: 2x2 blocks
    for (let row = 0; row < this.moduleCount - 1; row++) {
      for (let col = 0; col < this.moduleCount - 1; col++) {
        const color = this.modules[row][col];
        if (color === this.modules[row][col + 1] &&
            color === this.modules[row + 1][col] &&
            color === this.modules[row + 1][col + 1]) {
          lostPoint += 3;
        }
      }
    }

    // LEVEL 3: 1:1:3:1:1 pattern
    for (let row = 0; row < this.moduleCount; row++) {
      for (let col = 0; col < this.moduleCount - 6; col++) {
        if (this.modules[row][col] &&
            !this.modules[row][col + 1] &&
            this.modules[row][col + 2] &&
            this.modules[row][col + 3] &&
            this.modules[row][col + 4] &&
            !this.modules[row][col + 5] &&
            this.modules[row][col + 6]) {
          lostPoint += 40;
        }
      }
    }

    for (let col = 0; col < this.moduleCount; col++) {
      for (let row = 0; row < this.moduleCount - 6; row++) {
        if (this.modules[row][col] &&
            !this.modules[row + 1][col] &&
            this.modules[row + 2][col] &&
            this.modules[row + 3][col] &&
            this.modules[row + 4][col] &&
            !this.modules[row + 5][col] &&
            this.modules[row + 6][col]) {
          lostPoint += 40;
        }
      }
    }

    // LEVEL 4: Dark module ratio
    let darkCount = 0;
    for (let row = 0; row < this.moduleCount; row++) {
      for (let col = 0; col < this.moduleCount; col++) {
        if (this.modules[row][col]) darkCount++;
      }
    }

    const ratio = Math.abs(100 * darkCount / (this.moduleCount * this.moduleCount) - 50) / 5;
    lostPoint += ratio * 10;

    return lostPoint;
  }

  renderToCanvas(canvas, options = {}) {
    const cellSize = options.cellSize || 4;
    const margin = options.margin || 4;
    const colorDark = options.colorDark || '#000000';
    const colorLight = options.colorLight || '#ffffff';

    const size = this.moduleCount * cellSize + margin * 2;
    canvas.width = size;
    canvas.height = size;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = colorLight;
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = colorDark;
    for (let row = 0; row < this.moduleCount; row++) {
      for (let col = 0; col < this.moduleCount; col++) {
        if (this.modules[row][col]) {
          ctx.fillRect(
            margin + col * cellSize,
            margin + row * cellSize,
            cellSize,
            cellSize
          );
        }
      }
    }

    return canvas;
  }
}

// Convenience function
export function createQRCode(text, canvas, options = {}) {
  return QRCodeGenerator.generate(text, canvas, options);
}

// Export for module usage
export default { createQRCode, QRCodeGenerator };