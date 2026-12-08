-- Add UserBranch join table for Multi-Branch GM assignment
-- Allows a GM user to manage one or multiple specific branches (empty = entire company)

IF OBJECT_ID(N'[dbo].[UserBranch]', N'U') IS NULL
BEGIN
  CREATE TABLE [dbo].[UserBranch] (
    [id] NVARCHAR(1000) NOT NULL,
    [userId] NVARCHAR(1000) NOT NULL,
    [branchId] NVARCHAR(1000) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [UserBranch_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [UserBranch_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [UserBranch_userId_branchId_key] UNIQUE NONCLUSTERED ([userId], [branchId]),
    CONSTRAINT [UserBranch_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT [UserBranch_branchId_fkey] FOREIGN KEY ([branchId]) REFERENCES [dbo].[Branch]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
  );

  CREATE NONCLUSTERED INDEX [UserBranch_userId_idx] ON [dbo].[UserBranch]([userId]);
  CREATE NONCLUSTERED INDEX [UserBranch_branchId_idx] ON [dbo].[UserBranch]([branchId]);
END;
