-- Drops the shop books. This DELETES recorded returns, expenses, supplier payments, stock losses,
-- reorder levels and cash closings; export the table first. Stock levels stay as they are, but
-- orders with returned goods show their full balance again.
drop table if exists cp2_shop_books;
