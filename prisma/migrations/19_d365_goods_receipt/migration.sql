-- D365 Receive GR (RecieveConfirmation): สถานะการส่งรับสินค้าต่อใบงาน + ตาราง Log
IF COL_LENGTH(N'dbo.Job', N'd365GrStatus') IS NULL
BEGIN
  ALTER TABLE [dbo].[Job] ADD [d365GrStatus] NVARCHAR(1000) NULL;
END;
IF COL_LENGTH(N'dbo.Job', N'd365GrRef') IS NULL
BEGIN
  ALTER TABLE [dbo].[Job] ADD [d365GrRef] NVARCHAR(1000) NULL;
END;
IF COL_LENGTH(N'dbo.Job', N'd365GrMessage') IS NULL
BEGIN
  ALTER TABLE [dbo].[Job] ADD [d365GrMessage] NVARCHAR(1000) NULL;
END;
IF COL_LENGTH(N'dbo.Job', N'd365GrSentAt') IS NULL
BEGIN
  ALTER TABLE [dbo].[Job] ADD [d365GrSentAt] DATETIME2 NULL;
END;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'Job_d365GrStatus_idx' AND object_id = OBJECT_ID(N'dbo.Job'))
BEGIN
  CREATE NONCLUSTERED INDEX [Job_d365GrStatus_idx] ON [dbo].[Job]([d365GrStatus]);
END;

IF OBJECT_ID(N'dbo.D365GrLog', N'U') IS NULL
BEGIN
  CREATE TABLE [dbo].[D365GrLog] (
    [id] NVARCHAR(1000) NOT NULL,
    [jobId] NVARCHAR(1000) NOT NULL,
    [jobNumber] NVARCHAR(1000) NOT NULL,
    [invoiceId] NVARCHAR(1000) NULL,
    [invoiceNumber] NVARCHAR(1000) NULL,
    [poNumber] NVARCHAR(1000) NULL,
    [trigger] NVARCHAR(1000) NOT NULL,
    [companyCode] NVARCHAR(1000) NULL,
    [vendorAccount] NVARCHAR(1000) NULL,
    [status] NVARCHAR(1000) NOT NULL,
    [d365Status] NVARCHAR(1000) NULL,
    [httpStatus] INT NULL,
    [message] NVARCHAR(MAX) NULL,
    [requestUrl] NVARCHAR(1000) NULL,
    [requestPayload] NVARCHAR(MAX) NULL,
    [responseBody] NVARCHAR(MAX) NULL,
    [durationMs] INT NULL,
    [actorId] NVARCHAR(1000) NULL,
    [actorName] NVARCHAR(1000) NULL,
    [actorRole] NVARCHAR(1000) NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [D365GrLog_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [D365GrLog_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [D365GrLog_jobId_fkey] FOREIGN KEY ([jobId]) REFERENCES [dbo].[Job]([id]) ON DELETE CASCADE ON UPDATE CASCADE
  );
  CREATE NONCLUSTERED INDEX [D365GrLog_jobId_idx] ON [dbo].[D365GrLog]([jobId]);
  CREATE NONCLUSTERED INDEX [D365GrLog_invoiceId_idx] ON [dbo].[D365GrLog]([invoiceId]);
  CREATE NONCLUSTERED INDEX [D365GrLog_poNumber_idx] ON [dbo].[D365GrLog]([poNumber]);
  CREATE NONCLUSTERED INDEX [D365GrLog_status_idx] ON [dbo].[D365GrLog]([status]);
  CREATE NONCLUSTERED INDEX [D365GrLog_createdAt_idx] ON [dbo].[D365GrLog]([createdAt]);
END;
