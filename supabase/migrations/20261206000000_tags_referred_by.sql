-- Tags and "recommended by" on books.
--
-- tags: free-form labels, stored lowercase and trimmed by the app (so "Sci-Fi"
-- and "sci-fi" are one tag); filtered on the Library page.
-- referred_by: who recommended the book (free text, e.g. a person's name).

alter table reading.books
  add column tags text[] not null default '{}',
  add column referred_by text;

alter table reading.books
  add constraint books_tags_reasonable check (cardinality(tags) <= 30),
  add constraint books_referred_by_length check (char_length(referred_by) <= 200);

-- "Books with tag X" for one person.
create index books_tags_idx on reading.books using gin (tags);
