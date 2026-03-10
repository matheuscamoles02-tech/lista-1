-- Migration to add missing columns to the groups table
ALTER TABLE groups ADD COLUMN invite_link TEXT;
ALTER TABLE groups ADD COLUMN member_count INTEGER DEFAULT 0;
