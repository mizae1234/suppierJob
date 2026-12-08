-- One-time role rename migration:
--   Old ADMIN  (company-level manager) -> GM    (ผู้จัดการทั่วไป / ระดับบริษัท)
--   Old BRANCH (branch staff)          -> ADMIN (แอดมินสาขา)
-- Single-pass CASE UPDATE per table ensures ADMIN -> GM and BRANCH -> ADMIN
-- happen atomically per row without double conversion.
-- Also bumps User.sessionVersion so existing JWT cookies with old role names are invalidated.

IF OBJECT_ID(N'[dbo].[User]', N'U') IS NOT NULL
BEGIN
  UPDATE [dbo].[User]
  SET
    [role] = CASE [role]
      WHEN N'ADMIN'  THEN N'GM'
      WHEN N'BRANCH' THEN N'ADMIN'
      ELSE [role]
    END,
    [sessionVersion] = [sessionVersion] + 1
  WHERE [role] IN (N'ADMIN', N'BRANCH');
END;

IF OBJECT_ID(N'[dbo].[JobActivity]', N'U') IS NOT NULL
BEGIN
  UPDATE [dbo].[JobActivity]
  SET [actorRole] = CASE [actorRole]
    WHEN N'ADMIN'  THEN N'GM'
    WHEN N'BRANCH' THEN N'ADMIN'
    ELSE [actorRole]
  END
  WHERE [actorRole] IN (N'ADMIN', N'BRANCH');
END;

IF OBJECT_ID(N'[dbo].[AuditLog]', N'U') IS NOT NULL
BEGIN
  UPDATE [dbo].[AuditLog]
  SET [userRole] = CASE [userRole]
    WHEN N'ADMIN'  THEN N'GM'
    WHEN N'BRANCH' THEN N'ADMIN'
    ELSE [userRole]
  END
  WHERE [userRole] IN (N'ADMIN', N'BRANCH');
END;

IF OBJECT_ID(N'[dbo].[VehicleSlideLog]', N'U') IS NOT NULL
BEGIN
  UPDATE [dbo].[VehicleSlideLog]
  SET [actorRole] = CASE [actorRole]
    WHEN N'ADMIN'  THEN N'GM'
    WHEN N'BRANCH' THEN N'ADMIN'
    ELSE [actorRole]
  END
  WHERE [actorRole] IN (N'ADMIN', N'BRANCH');
END;

IF OBJECT_ID(N'[dbo].[D365PoLog]', N'U') IS NOT NULL
BEGIN
  UPDATE [dbo].[D365PoLog]
  SET [actorRole] = CASE [actorRole]
    WHEN N'ADMIN'  THEN N'GM'
    WHEN N'BRANCH' THEN N'ADMIN'
    ELSE [actorRole]
  END
  WHERE [actorRole] IN (N'ADMIN', N'BRANCH');
END;

IF OBJECT_ID(N'[dbo].[D365GrLog]', N'U') IS NOT NULL
BEGIN
  UPDATE [dbo].[D365GrLog]
  SET [actorRole] = CASE [actorRole]
    WHEN N'ADMIN'  THEN N'GM'
    WHEN N'BRANCH' THEN N'ADMIN'
    ELSE [actorRole]
  END
  WHERE [actorRole] IN (N'ADMIN', N'BRANCH');
END;
