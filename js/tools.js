// Tool registry: order = PRD numbering. `kw` powers search.
export const CATS = [
  { id: 'scan', name: 'Scan & Extract', color: '#1a73e8' },
  { id: 'pdf', name: 'PDF & Files', color: '#c5221f' },
  { id: 'photo', name: 'Photo & Privacy', color: '#b80672' },
];

export const TOOLS = [
  { id: 'scanner', n: 1, name: 'Document Scanner', sub: 'Scan & crop to PDF', cat: 'scan', color: '#1a73e8', icon: 'scanner',
    kw: 'scan scanner camera document paper receipt crop pdf page' },
  { id: 'bg-remover', n: 2, name: 'Background Remover', sub: 'Cut out any subject', cat: 'photo', color: '#8430ce', icon: 'cutout',
    kw: 'background remove remover cutout transparent png ai erase subject' },
  { id: 'ocr', n: 3, name: 'Image to Text', sub: 'Copy text from photos', cat: 'scan', color: '#137333', icon: 'text',
    kw: 'ocr text extract copy read recognize image to text screenshot' },
  { id: 'pdf-tools', n: 4, name: 'PDF Merge & Split', sub: 'Combine or pull pages', cat: 'pdf', color: '#c5221f', icon: 'merge',
    kw: 'pdf merge split combine join pages extract remove reorder' },
  { id: 'compress', n: 5, name: 'Compressor', sub: 'Shrink images & PDFs', cat: 'pdf', color: '#c26401', icon: 'compress',
    kw: 'compress compressor shrink reduce size smaller pdf image jpg photo' },
  { id: 'convert', n: 6, name: 'Format Converter', sub: 'HEIC, JPG, PNG, PDF', cat: 'pdf', color: '#6d4c41', icon: 'convert',
    kw: 'convert converter format heic jpg jpeg png webp pdf image' },
  { id: 'sign', n: 7, name: 'E-Signature', sub: 'Sign any PDF', cat: 'pdf', color: '#3949ab', icon: 'sign',
    kw: 'sign signature esign e-signature pdf autograph fill date' },
  { id: 'watermark', n: 8, name: 'Watermark & Blur', sub: 'Brand or hide details', cat: 'photo', color: '#b80672', icon: 'drop',
    kw: 'watermark blur hide privacy logo text redact pixelate face plate' },
  { id: 'qr', n: 9, name: 'QR & Barcode', sub: 'Scan or make codes', cat: 'scan', color: '#455a64', icon: 'qr',
    kw: 'qr barcode scan generate create wifi code reader' },
  { id: 'voice', n: 10, name: 'Voice to Note', sub: 'Speak, get text', cat: 'scan', color: '#00838f', icon: 'mic',
    kw: 'voice transcribe transcriber speech note record audio dictation mic' },
];
