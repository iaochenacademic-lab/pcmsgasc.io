-- The club counts its year in three terms (第一段, 第二段, 第三段). The site went live in the
-- second term of 2026–2027, so the seeded first cycle is that term, not "第一期".
UPDATE cycles SET name = '第二段' WHERE id = 'initial' AND name = '第一期';
