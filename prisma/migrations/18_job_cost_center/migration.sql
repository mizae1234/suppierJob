-- Add costCenter column to Job for D365 ItemNumber mapping (STORE | SALES | MARKETING | SERVICE)
IF COL_LENGTH(N'dbo.Job', N'costCenter') IS NULL
BEGIN
  ALTER TABLE [dbo].[Job] ADD [costCenter] NVARCHAR(1000) NULL;
END;
