BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[Video] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [title] NVARCHAR(200) NOT NULL,
    [topic] NVARCHAR(200) NOT NULL,
    [category] NVARCHAR(64) NOT NULL,
    [pillar] NVARCHAR(64),
    [slot] NVARCHAR(16),
    [stage] NVARCHAR(32) NOT NULL CONSTRAINT [Video_stage_df] DEFAULT 'idea',
    [stageAuto] BIT NOT NULL CONSTRAINT [Video_stageAuto_df] DEFAULT 1,
    [stageModesJson] NVARCHAR(max),
    [workspaceJson] NVARCHAR(max),
    [folderName] NVARCHAR(200),
    [videoPath] NVARCHAR(400),
    [thumbnailPath] NVARCHAR(400),
    [targetDate] DATETIME2,
    [ideaId] UNIQUEIDENTIFIER,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Video_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Video_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[ContentIdea] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [title] NVARCHAR(200) NOT NULL,
    [category] NVARCHAR(64) NOT NULL,
    [description] NVARCHAR(2000),
    [fact] NVARCHAR(1000),
    [hook] NVARCHAR(400),
    [difficulty] INT NOT NULL CONSTRAINT [ContentIdea_difficulty_df] DEFAULT 3,
    [interest] INT NOT NULL CONSTRAINT [ContentIdea_interest_df] DEFAULT 3,
    [priority] NVARCHAR(16) NOT NULL CONSTRAINT [ContentIdea_priority_df] DEFAULT 'medium',
    [status] NVARCHAR(16) NOT NULL CONSTRAINT [ContentIdea_status_df] DEFAULT 'new',
    [favorite] BIT NOT NULL CONSTRAINT [ContentIdea_favorite_df] DEFAULT 0,
    [referencesJson] NVARCHAR(max),
    [source] NVARCHAR(32) NOT NULL CONSTRAINT [ContentIdea_source_df] DEFAULT 'manual',
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ContentIdea_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ContentIdea_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[Prompt] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [category] NVARCHAR(64) NOT NULL,
    [description] NVARCHAR(1000),
    [tagsJson] NVARCHAR(2000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Prompt_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Prompt_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[PromptVersion] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [promptId] UNIQUEIDENTIFIER NOT NULL,
    [version] INT NOT NULL,
    [content] NVARCHAR(max) NOT NULL,
    [note] NVARCHAR(400),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PromptVersion_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [PromptVersion_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [PromptVersion_promptId_version_key] UNIQUE NONCLUSTERED ([promptId],[version])
);

-- CreateTable
CREATE TABLE [dbo].[Asset] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [kind] NVARCHAR(32) NOT NULL,
    [fileName] NVARCHAR(260) NOT NULL,
    [path] NVARCHAR(600) NOT NULL,
    [sizeBytes] BIGINT,
    [stored] BIT NOT NULL CONSTRAINT [Asset_stored_df] DEFAULT 0,
    [note] NVARCHAR(1000),
    [videoId] UNIQUEIDENTIFIER,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Asset_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Asset_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[Platform] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [key] NVARCHAR(32) NOT NULL,
    [name] NVARCHAR(64) NOT NULL,
    [status] NVARCHAR(16) NOT NULL CONSTRAINT [Platform_status_df] DEFAULT 'active',
    [handle] NVARCHAR(200),
    [url] NVARCHAR(400),
    [sortOrder] INT NOT NULL CONSTRAINT [Platform_sortOrder_df] DEFAULT 0,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Platform_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Platform_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [Platform_key_key] UNIQUE NONCLUSTERED ([key])
);

-- CreateTable
CREATE TABLE [dbo].[PublishingRecord] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [videoId] UNIQUEIDENTIFIER NOT NULL,
    [platformId] UNIQUEIDENTIFIER NOT NULL,
    [caption] NVARCHAR(max),
    [hashtags] NVARCHAR(1000),
    [coverPath] NVARCHAR(600),
    [scheduledAt] DATETIME2,
    [status] NVARCHAR(16) NOT NULL CONSTRAINT [PublishingRecord_status_df] DEFAULT 'draft',
    [publishedUrl] NVARCHAR(600),
    [publishedAt] DATETIME2,
    [checklistJson] NVARCHAR(2000),
    [note] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PublishingRecord_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [PublishingRecord_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [PublishingRecord_videoId_platformId_key] UNIQUE NONCLUSTERED ([videoId],[platformId])
);

-- CreateTable
CREATE TABLE [dbo].[PublishingSlot] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [time] NVARCHAR(5) NOT NULL,
    [weekdays] NVARCHAR(7) NOT NULL CONSTRAINT [PublishingSlot_weekdays_df] DEFAULT '1111111',
    [label] NVARCHAR(64),
    [active] BIT NOT NULL CONSTRAINT [PublishingSlot_active_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PublishingSlot_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [PublishingSlot_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[AnalyticsSnapshot] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [videoId] UNIQUEIDENTIFIER,
    [platformId] UNIQUEIDENTIFIER NOT NULL,
    [reportDate] DATE NOT NULL,
    [views] INT,
    [likes] INT,
    [comments] INT,
    [shares] INT,
    [reach] INT,
    [followersGained] INT,
    [avgWatchSec] FLOAT(53),
    [retentionPct] FLOAT(53),
    [source] NVARCHAR(16) NOT NULL CONSTRAINT [AnalyticsSnapshot_source_df] DEFAULT 'manual',
    [importBatch] NVARCHAR(64),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [AnalyticsSnapshot_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [AnalyticsSnapshot_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[FollowerCount] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [platformId] UNIQUEIDENTIFIER NOT NULL,
    [date] DATE NOT NULL,
    [followers] INT NOT NULL,
    [source] NVARCHAR(16) NOT NULL CONSTRAINT [FollowerCount_source_df] DEFAULT 'manual',
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [FollowerCount_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [FollowerCount_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [FollowerCount_platformId_date_key] UNIQUE NONCLUSTERED ([platformId],[date])
);

-- CreateTable
CREATE TABLE [dbo].[Sponsorship] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [brand] NVARCHAR(200) NOT NULL,
    [status] NVARCHAR(16) NOT NULL CONSTRAINT [Sponsorship_status_df] DEFAULT 'lead',
    [value] DECIMAL(18,2),
    [currency] NVARCHAR(3) NOT NULL CONSTRAINT [Sponsorship_currency_df] DEFAULT 'PHP',
    [startDate] DATE,
    [endDate] DATE,
    [deliverables] NVARCHAR(2000),
    [contact] NVARCHAR(400),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Sponsorship_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Sponsorship_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[RevenueEntry] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [date] DATE NOT NULL,
    [category] NVARCHAR(32) NOT NULL,
    [amount] DECIMAL(18,2) NOT NULL,
    [currency] NVARCHAR(3) NOT NULL CONSTRAINT [RevenueEntry_currency_df] DEFAULT 'PHP',
    [note] NVARCHAR(1000),
    [platformId] UNIQUEIDENTIFIER,
    [sponsorshipId] UNIQUEIDENTIFIER,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RevenueEntry_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [RevenueEntry_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[Expense] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [date] DATE NOT NULL,
    [category] NVARCHAR(32) NOT NULL,
    [amount] DECIMAL(18,2) NOT NULL,
    [currency] NVARCHAR(3) NOT NULL CONSTRAINT [Expense_currency_df] DEFAULT 'PHP',
    [note] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Expense_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Expense_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[AffiliateLink] (
    [id] UNIQUEIDENTIFIER NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [url] NVARCHAR(600) NOT NULL,
    [program] NVARCHAR(200),
    [clicks] INT NOT NULL CONSTRAINT [AffiliateLink_clicks_df] DEFAULT 0,
    [conversions] INT NOT NULL CONSTRAINT [AffiliateLink_conversions_df] DEFAULT 0,
    [note] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [AffiliateLink_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [AffiliateLink_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[ActivityEvent] (
    [id] INT NOT NULL IDENTITY(1,1),
    [at] DATETIME2 NOT NULL CONSTRAINT [ActivityEvent_at_df] DEFAULT CURRENT_TIMESTAMP,
    [kind] NVARCHAR(32) NOT NULL,
    [message] NVARCHAR(1000) NOT NULL,
    [videoId] UNIQUEIDENTIFIER,
    [ideaId] UNIQUEIDENTIFIER,
    CONSTRAINT [ActivityEvent_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Video_stage_idx] ON [dbo].[Video]([stage]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Video_folderName_idx] ON [dbo].[Video]([folderName]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Video_targetDate_idx] ON [dbo].[Video]([targetDate]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ContentIdea_status_idx] ON [dbo].[ContentIdea]([status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ContentIdea_category_idx] ON [dbo].[ContentIdea]([category]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Prompt_category_idx] ON [dbo].[Prompt]([category]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Asset_kind_idx] ON [dbo].[Asset]([kind]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Asset_videoId_idx] ON [dbo].[Asset]([videoId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PublishingRecord_scheduledAt_idx] ON [dbo].[PublishingRecord]([scheduledAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PublishingRecord_status_idx] ON [dbo].[PublishingRecord]([status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AnalyticsSnapshot_videoId_platformId_reportDate_idx] ON [dbo].[AnalyticsSnapshot]([videoId], [platformId], [reportDate]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AnalyticsSnapshot_reportDate_idx] ON [dbo].[AnalyticsSnapshot]([reportDate]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RevenueEntry_date_idx] ON [dbo].[RevenueEntry]([date]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Expense_date_idx] ON [dbo].[Expense]([date]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ActivityEvent_at_idx] ON [dbo].[ActivityEvent]([at]);

-- AddForeignKey
ALTER TABLE [dbo].[Video] ADD CONSTRAINT [Video_ideaId_fkey] FOREIGN KEY ([ideaId]) REFERENCES [dbo].[ContentIdea]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[PromptVersion] ADD CONSTRAINT [PromptVersion_promptId_fkey] FOREIGN KEY ([promptId]) REFERENCES [dbo].[Prompt]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Asset] ADD CONSTRAINT [Asset_videoId_fkey] FOREIGN KEY ([videoId]) REFERENCES [dbo].[Video]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[PublishingRecord] ADD CONSTRAINT [PublishingRecord_videoId_fkey] FOREIGN KEY ([videoId]) REFERENCES [dbo].[Video]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[PublishingRecord] ADD CONSTRAINT [PublishingRecord_platformId_fkey] FOREIGN KEY ([platformId]) REFERENCES [dbo].[Platform]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[AnalyticsSnapshot] ADD CONSTRAINT [AnalyticsSnapshot_videoId_fkey] FOREIGN KEY ([videoId]) REFERENCES [dbo].[Video]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[AnalyticsSnapshot] ADD CONSTRAINT [AnalyticsSnapshot_platformId_fkey] FOREIGN KEY ([platformId]) REFERENCES [dbo].[Platform]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[FollowerCount] ADD CONSTRAINT [FollowerCount_platformId_fkey] FOREIGN KEY ([platformId]) REFERENCES [dbo].[Platform]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RevenueEntry] ADD CONSTRAINT [RevenueEntry_platformId_fkey] FOREIGN KEY ([platformId]) REFERENCES [dbo].[Platform]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RevenueEntry] ADD CONSTRAINT [RevenueEntry_sponsorshipId_fkey] FOREIGN KEY ([sponsorshipId]) REFERENCES [dbo].[Sponsorship]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

