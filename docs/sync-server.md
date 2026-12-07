# חשבון משותף: הפעלת השרת (פעם אחת)

השרת שומר "קופסה נעולה" אחת לכל חשבון משותף. הקופסה מוצפנת בטלפון, והמפתח שלה נמצא רק בשני הטלפונים
(הוא עובר בתוך קוד ההזמנה ולא נשלח לשרת). השרת לא יכול לפתוח אותה. אין בשרת שמות, מייל או סכומים.
מה כן השרת רואה: מספר קופסה אקראי, הגודל שלה, מתי היא השתנתה, ואת כתובת האינטרנט (IP) של שני הטלפונים
כשהאפליקציה פתוחה (בדיקה כל 45 שניות). כלומר אפשר לדעת ששני מכשירים משתמשים באותה קופסה ומתי, אבל לא מה יש בה.

## מה שחר עושה (כ-10 דקות, חינם)

1. נרשמים ב-https://supabase.com (מסלול Free). יוצרים פרויקט חדש, אזור: Frankfurt (eu-central-1).
2. בתפריט: **SQL Editor** ← New query ← מדביקים את כל הקוד שלמטה ← **Run**.
3. בתפריט: **Project Settings ← API**. מעתיקים שני דברים ושולחים ל-Claude:
   - **Project URL** (נראה כמו `https://abcd1234.supabase.co`)
   - **anon public key** (מפתח ארוך). המפתח הזה ציבורי מעצם הגדרתו. **לא** לשלוח את `service_role`.

Claude מכניס אותם ל-`js/sync-config.js` ומוסיף את הכתובת לשורת ה-CSP ב-`index.html` (זו הכתובת היחידה שהאפליקציה תוכל לפנות אליה).

## הקוד להדבקה

```sql
-- One locked box per shared account. The app cannot read or list this table directly:
-- it only calls the three functions below, and each needs the box id (and, to write or delete, the write code).
create table if not exists public.rooms (
  id         text primary key check (length(id) between 16 and 40),
  secret     text not null,              -- sha-256 of the write code (the code itself never reaches the server)
  ver        bigint not null default 1,
  blob       text not null check (length(blob) < 6000000),
  updated_at timestamptz not null default now()
);
alter table public.rooms enable row level security;
revoke all on public.rooms from anon, authenticated;

create or replace function public.room_get(p_id text)
returns table (ver bigint, blob text) language sql security definer set search_path = public as $$
  select r.ver, r.blob from public.rooms r where r.id = p_id;
$$;

-- p_ver = 0 creates the box; otherwise it writes only if nobody wrote since p_ver.
-- Returns the new version; -1 = someone wrote first (read again); -2 = refused (wrong write code, too big, or the server is full).
create or replace function public.room_put(p_id text, p_secret text, p_ver bigint, p_blob text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  if length(p_blob) >= 6000000 then return -2; end if;
  if p_ver = 0 then
    -- a cap on how many boxes can exist, so nobody can fill the free storage (a couple of phones need one box per shared account)
    if (select count(*) from public.rooms) >= 200 then return -2; end if;
    insert into public.rooms (id, secret, blob) values (p_id, p_secret, p_blob) on conflict (id) do nothing returning ver into v;
    if v is null then return -1; end if;
    return v;
  end if;
  update public.rooms set blob = p_blob, ver = ver + 1, updated_at = now()
    where id = p_id and secret = p_secret and ver = p_ver returning ver into v;
  if v is not null then return v; end if;
  if exists (select 1 from public.rooms where id = p_id and secret = p_secret) then return -1; end if;
  return -2;
end $$;

create or replace function public.room_delete(p_id text, p_secret text)
returns void language sql security definer set search_path = public as $$
  delete from public.rooms where id = p_id and secret = p_secret;
$$;

revoke all on function public.room_get(text), public.room_put(text, text, bigint, text), public.room_delete(text, text) from public;
grant execute on function public.room_get(text), public.room_put(text, text, bigint, text), public.room_delete(text, text) to anon;
```

## מה כדאי לדעת

- **קוד ההזמנה = מפתח לחשבון.** מי שמחזיק בו רואה את החשבון המשותף ויכול לשנות אותו. שולחים אותו רק לבת הזוג.
- **קובץ הגיבוי** מכיל גם את קוד ההזמנה של כל חשבון משותף (בתוך ההצפנה). מי שיש לו את הקובץ וגם את סיסמת הגיבוי יכול להצטרף לחשבון המשותף.
- **הפסקת שיתוף** מוחקת את הקופסה מהשרת. בשני הטלפונים הנתונים נשארים, כל אחד עם העותק שלו.
- **בלי אינטרנט** הכול ממשיך לעבוד, והסנכרון מתבצע כשהחיבור חוזר.
- מסלול Free של Supabase מספיק בהרבה. פרויקט שלא נפתח במשך שבוע נכנס להשהיה, ואז צריך ללחוץ "Restore" באתר שלהם (הנתונים לא נמחקים).
