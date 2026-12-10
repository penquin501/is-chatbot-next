ALTER TABLE public.chat_sessions
ADD COLUMN title_source text NOT NULL DEFAULT 'initial';

ALTER TABLE public.chat_sessions
ADD CONSTRAINT chat_sessions_title_source_check
CHECK (title_source IN ('initial', 'ai', 'user'));
