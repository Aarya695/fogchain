import { messages } from "./messages";
export type Language = "en" | "hi";
export type Label = keyof typeof messages;
export function localize(language: Language) {
  const hi = language === "hi",
    locale = hi ? "hi-IN" : "en-IN";
  const t = (key: Label, values: Record<string, string | number> = {}) =>
    messages[key][hi ? 1 : 0].replace(/\{(\w+)\}/g, (_, n) =>
      String(values[n] ?? "—"),
    );
  const label = (key: string) =>
    Object.hasOwn(messages, key) ? t(key as Label) : key.replaceAll("_", " ");
  const date = (value: string, zone = "Asia/Kolkata", short = false) =>
    new Intl.DateTimeFormat(locale, {
      ...(short ? {} : { day: "numeric", month: "short" }),
      hour: "numeric",
      minute: "2-digit",
      timeZone: zone,
    }).format(new Date(value));
  const money = (n: number) =>
    new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(n);
  const duration = (m: number) => {
    if (!Number.isSafeInteger(m) || m < 0) return "—";
    const h = Math.floor(m / 60);
    return [
      h ? h + " " + t(h === 1 ? "hour" : "hours") : "",
      m % 60 || !h ? (m % 60) + " " + t("min") : "",
    ]
      .filter(Boolean)
      .join(" ");
  };
  return { language, hi, t, label, date, money, duration };
}
export type UI = ReturnType<typeof localize>;
