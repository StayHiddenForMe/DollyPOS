export function formatINR(amount: number | undefined | null): string {
  if (amount === undefined || amount === null || isNaN(amount)) return '₹0.00';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * Compact Indian currency formatting (K, L, Cr) for KPI cards so large numbers
 * and negative signs never wrap or clip across lines.
 * E.g. 1150 -> ₹1.15K | 150000 -> ₹1.50L | 12500000 -> ₹1.25Cr | -2550 -> -₹2.55K
 */
export function formatCompactINR(amount: number | undefined | null): string {
  if (amount === undefined || amount === null || isNaN(amount)) return '₹0';
  if (Math.abs(amount) < 0.005) return '₹0';
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);

  if (abs >= 1_00_00_000) {
    return `${sign}₹${(abs / 1_00_00_000).toFixed(2)}Cr`;
  }
  if (abs >= 1_00_000) {
    return `${sign}₹${(abs / 1_00_000).toFixed(2)}L`;
  }
  if (abs >= 1_000) {
    return `${sign}₹${(abs / 1_000).toFixed(2)}K`;
  }
  return `${sign}₹${abs % 1 === 0 ? abs.toFixed(0) : abs.toFixed(2)}`;
}

export function formatNumber(val: number | undefined | null): string {
  if (val === undefined || val === null || isNaN(val)) return '0';
  return new Intl.NumberFormat('en-IN').format(val);
}

export function formatISTDate(dateStr: string | Date | undefined | null): string {
  if (!dateStr) return '-';
  try {
    let d: Date;
    if (typeof dateStr === 'string') {
      // If the ISO string from backend is UTC without timezone offset, append 'Z' so JS treats as UTC
      const clean = dateStr.includes('Z') || dateStr.includes('+') ? dateStr : `${dateStr}Z`;
      d = new Date(clean);
    } else {
      d = dateStr;
    }
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).format(d).replace(/\//g, '-');
  } catch (e) {
    return String(dateStr);
  }
}

/**
 * Strips curly braces but preserves the speed dial / tag inside.
 * Used everywhere in the UI and on barcode stickers.
 * E.g. "Dress {FD175}" -> "Dress FD175"
 */
export function formatDisplayName(rawName?: string | null): string {
  if (!rawName) return '';
  return rawName.replace(/\{([^}]+)\}/g, '$1').replace(/\s+/g, ' ').trim();
}

/**
 * Completely removes the curly braces AND whatever is inside them.
 * Used exclusively on customer bills, thermal receipts, WhatsApp bills, and invoices.
 * E.g. "Dress {FD175}" -> "Dress"
 */
export function formatBillItemName(rawName?: string | null): string {
  if (!rawName) return '';
  const cleaned = rawName.replace(/\{[^}]*\}/g, '').replace(/\s+/g, ' ').trim();
  return cleaned || rawName;
}

export function playBeepSuccess() {
  if (typeof window !== 'undefined' && localStorage.getItem('dolly_sound_enabled') === 'false') return;
  try {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.1, ctx.currentTime);
    osc.start();
    osc.stop(ctx.currentTime + 0.1);
  } catch (e) {
    // Audio context not allowed or unsupported
  }
}

export function playSuccessChime() {
  if (typeof window !== 'undefined' && localStorage.getItem('dolly_sound_enabled') === 'false') return;
  try {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.08);
      gain.gain.setValueAtTime(0.12, now + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.3);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.3);
    });
  } catch (e) {}
}

