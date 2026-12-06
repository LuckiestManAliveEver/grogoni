-- Drops pay links. Links already sent stop working; shops send new ones. Payments are unaffected.
drop table if exists cp2_pay_links;
