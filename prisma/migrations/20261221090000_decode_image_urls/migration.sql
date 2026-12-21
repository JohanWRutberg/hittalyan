-- Stockholms bildadresser sparades med HTML-kodningen kvar ("entre-&amp;-forrad.jpg"),
-- och sådana adresser ger 404 hos förmedlingen. Parsern avkodar nu; det här rättar
-- det som redan ligger sparat, i annonserna och i Instagraminläggen.
UPDATE "Listing"
SET "images" = ARRAY(SELECT replace(u, '&amp;', '&') FROM unnest("images") WITH ORDINALITY AS t(u, n) ORDER BY n)
WHERE array_to_string("images", ' ') LIKE '%&amp;%';

UPDATE "InstagramPost"
SET "images" = ARRAY(SELECT replace(u, '&amp;', '&') FROM unnest("images") WITH ORDINALITY AS t(u, n) ORDER BY n)
WHERE array_to_string("images", ' ') LIKE '%&amp;%';
