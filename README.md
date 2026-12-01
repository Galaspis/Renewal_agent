# כָּרבוֹל (Karbol)

A family board for everything that renews: insurance policies, licences, subscriptions, domains, warranties. Forward a renewal email to the tool's address and it becomes an item, with a receipt email you can act on. Reminders carry one-tap buttons and keep coming until you answer. The rooster is the brand: it calls for attention.

Live at **https://karbol.gallab.top** behind the gallab Google login (the previous address redirects there). Deployed by pushing to `master`: the GitHub Action rebuilds the container on the gallab server and installs the Caddy site.

## Where things are

| What | Where |
|---|---|
| Brand kit (logos, icons, colours, fonts, guidelines) | `karbol-brand-kit/` (source of truth); the app uses copies in `public/brand/` and `src/app/fonts/` |
| Reminders: ladder, buttons, acknowledgement, daily timing, what the app shows | `docs/reminders.md` |
| Receipt emails and the one-tap buttons | `src/lib/receipts.ts`, `src/lib/action-links.ts`, page `src/app/a/[token]/route.ts` |
| Forwarded email intake (Resend webhook) | `src/app/api/inbound/route.ts`, `src/lib/inbound.ts`, `src/lib/ingest-email.ts` |
| Monthly insurance import | `src/app/api/import/route.ts`, `src/lib/import-scan.ts` (see "ייבוא חודשי" below) |
| Caddy site (public paths, login) | `deploy/renewals.caddy` |
| Example environment | `.env.example` |

## ייבוא חודשי

ב־1 בכל חודש אוטומציה חיצונית שולחת מייל "🛡️ עדכון ביטוחים חודשי" עם רשימת שינויים ב־JSON. משימה מתוזמנת של Claude Code על המחשב (`monthly-insurance-dashboard-update`, ‏10:00) קוראת את המייל ושולחת את הרשימה ל־`POST https://karbol.gallab.top/api/import`, עם `Authorization: Bearer <CRON_SECRET>`. אותו ערך נמצא ב־`/srv/renewals/.env` בשרת וב־`.env.local` על המחשב (לא ב־git).

גוף הבקשה: `{ "source": "<נושא המייל>", "changes": [ ... ] }`. לכל שינוי הכלי עונה באחת משלוש תשובות:

| תשובה | מתי | מה קורה |
|---|---|---|
| `updated` | מספר הפוליסה מתאים לפריט פעיל, או ששם / חברה מתאימים לפריט **אחד בלבד** מאותו סוג ביטוח | מתעדכנים תאריך חידוש, תאריך התחלה ומחיר שנתי; "דורש החלטה" מדליק את הסימון "דורש טיפול" |
| `draft` | אין התאמה, או שיש ספק (כמה מועמדים, מספר פוליסה אחר) | טיוטה ב"טיוטות" לאישור |
| `duplicate` | כבר נוצרה טיוטה לאותו `id` | כלום |

- בהערות הפריט: מה שמעל השורה "— מהסריקה החודשית —" שלכם ונשמר; מה שמתחתיה נכתב מחדש בכל ייבוא.
- תאריך סיום מוקדם בכמעט שנה ומעלה מהתאריך השמור שייך למחזור שכבר חודש: התאריכים והמחיר נשארים (`keptDates`).
- טיוטה שאושרה נכנסת כביטוח בלי סוג (רכב / דירה וכו׳); בוחרים אותו בעריכת הפריט.

## Run it on this PC

```bash
npm install
npm run dev
```

Then open the address `next dev` prints and log in with the family password from `.env.local` (locally there is no Google login; on the server the hub's login replaces it).

## Design

Palette and type come from the brand guide (`karbol-brand-kit/guidelines/brand-guide-he.md`): navy `#101D55` for text, blue `#2451D1` for navigation and the summary band, orange `#FF7048` for the one important action (dark text on orange, white on blue), alert red `#D63232`, background `#F2F6FC`. Heebo, weights 400–800. Tokens live in `src/app/globals.css`; shared button and card classes in `src/components/styles.ts`; the 30 Karbol icons as React components in `src/components/Icons.tsx`.
