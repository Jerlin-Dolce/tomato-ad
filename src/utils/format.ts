export function fmtInr(val: number | null | undefined, compact = false): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  const sign = val < 0 ? "-" : "";
  const abs = Math.abs(val);
  if (compact) {
    if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)} Cr`;
    if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)} L`;
    if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(1)}K`;
  }
  return `${sign}₹${Math.round(abs).toLocaleString("en-IN")}`;
}

export function fmtInrFull(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return `₹${val.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function fmtNum(val: number | null | undefined, decimals = 0): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return val.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function fmtPct(ratioOrPct: number | null | undefined, isRatio = false, decimals = 2): string {
  if (ratioOrPct === null || ratioOrPct === undefined || Number.isNaN(ratioOrPct)) return "—";
  const v = isRatio ? ratioOrPct * 100 : ratioOrPct;
  return `${v.toFixed(decimals)}%`;
}

export function fmtRoas(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return `${val.toFixed(decimals)}x`;
}
