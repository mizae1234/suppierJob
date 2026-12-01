-- Migration 17: DB-driven master rates, branch zones, warehouse mappings, and slide pricing rules

IF COL_LENGTH('dbo.Branch', 'zoneCode') IS NULL
BEGIN
    ALTER TABLE [dbo].[Branch] ADD [zoneCode] NVARCHAR(1000) NULL;
END;

IF COL_LENGTH('dbo.Branch', 'defaultWarehouseId') IS NULL
BEGIN
    ALTER TABLE [dbo].[Branch] ADD [defaultWarehouseId] NVARCHAR(1000) NULL;
END;

IF COL_LENGTH('dbo.D365Warehouse', 'showroomBranchCode') IS NULL
BEGIN
    ALTER TABLE [dbo].[D365Warehouse] ADD [showroomBranchCode] NVARCHAR(1000) NULL;
END;

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = 'D365Warehouse_showroomBranchCode_idx'
      AND object_id = OBJECT_ID('dbo.D365Warehouse')
)
BEGIN
    CREATE NONCLUSTERED INDEX [D365Warehouse_showroomBranchCode_idx]
        ON [dbo].[D365Warehouse]([showroomBranchCode]);
END;

IF OBJECT_ID('dbo.SlidePricingConfig', 'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[SlidePricingConfig] (
        [id] NVARCHAR(1000) NOT NULL,
        [supplierId] NVARCHAR(1000) NOT NULL,
        [pricingStrategy] NVARCHAR(1000) NOT NULL CONSTRAINT [SlidePricingConfig_pricingStrategy_df] DEFAULT 'BRACKET_AND_PER_KM',
        [shortName] NVARCHAR(1000) NULL,
        [areaDescription] NVARCHAR(1000) NULL,
        [recommendedZones] NVARCHAR(1000) NULL,
        [recommendReason] NVARCHAR(1000) NULL,
        [branchFlatRate] FLOAT(53) NULL,
        [specialZoneCode] NVARCHAR(1000) NULL,
        [specialZoneLabel] NVARCHAR(1000) NULL,
        [specialZoneFlatRate] FLOAT(53) NULL,
        [maxTierKm] FLOAT(53) NULL,
        [overMaxFallbackCost] FLOAT(53) NULL,
        [defaultPerKmRate] FLOAT(53) NULL,
        [minCost] FLOAT(53) NULL,
        [tiersJson] NVARCHAR(MAX) NULL,
        [isActive] BIT NOT NULL CONSTRAINT [SlidePricingConfig_isActive_df] DEFAULT 1,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [SlidePricingConfig_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [SlidePricingConfig_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [SlidePricingConfig_supplierId_key] UNIQUE NONCLUSTERED ([supplierId]),
        CONSTRAINT [SlidePricingConfig_supplierId_fkey] FOREIGN KEY ([supplierId]) REFERENCES [dbo].[Supplier]([id]) ON DELETE CASCADE ON UPDATE CASCADE
    );
END;
