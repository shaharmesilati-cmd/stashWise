// Where shared accounts keep their locked boxes. Empty = sharing is off and the app makes no network request at all.
// To turn it on: create the free Supabase project (docs/sync-server.md), put its address and public "anon" key here,
// and add the same address to connect-src in the CSP line of index.html. Both are public by design: the server
// only ever receives boxes that are encrypted on the phone.
export const SYNC = {
  url: 'https://ijrsnvvewwbqhzvaqilx.supabase.co',
  key: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlqcnNudnZld3dicWh6dmFxaWx4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY2NTA4NDksImV4cCI6MjExMjIyNjg0OX0.tYn38qqbVNLpezqaw9XSAqJ6RxWLJmVrj9DtaRpGytc',
};
