// Shared display vocabulary. Never pass rule selectors to a customer component.
export const helpLinks = {
  apple: ["Apple eSIM setup", "https://support.apple.com/en-us/118669"],
  android: ["Google Pixel SIM setup", "https://support.google.com/pixelphone/answer/9449293"],
  steam: ["Steam wallet redemption", "https://store.steampowered.com/account/redeemwalletcode"],
  google: ["Google Play redemption", "https://play.google.com/redeem"],
  microsoft: ["Microsoft redemption", "https://redeem.microsoft.com/"],
  roblox: ["Roblox redemption", "https://www.roblox.com/redeem"],
  twofa: ["2FA Verification Code Generator (2fa.run)", "https://2fa.run"],
} as const;
export const layouts = {
  email: ["Email", "Password"],
  username: ["Username", "Password"],
  recovery: ["Email", "Password", "Recovery email"],
  both: ["Username", "Email", "Password"],
} as const;
export type Format = { layout: keyof typeof layouts; separator: ":" | "|" | ";" };
export type Instructions = { title: string; steps: string[]; link?: keyof typeof helpLinks; format?: Format };

export function fieldsFor(line: string, format?: Format) {
  if (!format) return null;
  const values = line.split(format.separator);
  const labels = layouts[format.layout];
  if (!labels || values.length !== labels.length || values.some(value => !value.trim())) return null;
  if (labels.some((label, index) => label.toLowerCase().includes("email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values[index]))) return null;
  return labels.map((label, index) => ({ label, value: values[index] }));
}
