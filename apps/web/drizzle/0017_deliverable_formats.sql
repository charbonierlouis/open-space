ALTER TABLE "deliverables" DROP CONSTRAINT "deliverables_kind_check";--> statement-breakpoint
ALTER TABLE "deliverables" ADD CONSTRAINT "deliverables_kind_check" CHECK ("deliverables"."kind" IN ('html', 'markdown', 'mermaid', 'image', 'csv', 'subtitles', 'pdf', 'json', 'code', 'text', 'document', 'spreadsheet', 'presentation', 'notebook', 'audio', 'video', 'other'));--> statement-breakpoint
-- Reclasse les livrables « other » existants d'après l'extension du nom de fichier (même règle que le
-- domaine : insensible à la casse, un nom qui n'est que « .docx » n'a pas d'extension).
UPDATE "deliverables" SET "kind" = CASE
	WHEN lower("path") ~ '(^|/)[^/]+\.docx$' THEN 'document'
	WHEN lower("path") ~ '(^|/)[^/]+\.xlsx$' THEN 'spreadsheet'
	WHEN lower("path") ~ '(^|/)[^/]+\.pptx$' THEN 'presentation'
	WHEN lower("path") ~ '(^|/)[^/]+\.ipynb$' THEN 'notebook'
	WHEN lower("path") ~ '(^|/)[^/]+\.(mp3|wav)$' THEN 'audio'
	WHEN lower("path") ~ '(^|/)[^/]+\.(mp4|webm)$' THEN 'video'
	ELSE "kind"
END WHERE "kind" = 'other';
