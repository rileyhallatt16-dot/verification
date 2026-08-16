require("dotenv").config();

const {
    Client,
    GatewayIntentBits,
    Partials,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    SlashCommandBuilder,
    PermissionFlagsBits,
    REST,
    Routes
} = require("discord.js");

const Database = require("better-sqlite3");

// ======================================================
// CONFIG
// ======================================================

const TOKEN = process.env.TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;

if (!TOKEN || !CLIENT_ID) {
    console.error("❌ TOKEN or CLIENT_ID is missing from .env");
    process.exit(1);
}

// ======================================================
// DATABASE
// ======================================================

const db = new Database("database.sqlite");

db.prepare(`
    CREATE TABLE IF NOT EXISTS guild_config (
        guild_id TEXT PRIMARY KEY,
        role_id TEXT,
        channel_id TEXT
    )
`).run();

// ======================================================
// DISCORD CLIENT
// ======================================================

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers
    ],
    partials: [
        Partials.GuildMember
    ]
});

// ======================================================
// COMMANDS
// ======================================================

const commands = [

    new SlashCommandBuilder()
        .setName("setrole")
        .setDescription("Set the role users receive when they verify.")
        .addRoleOption(option =>
            option
                .setName("role")
                .setDescription("The verification role")
                .setRequired(true)
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    new SlashCommandBuilder()
        .setName("setchannel")
        .setDescription("Set the channel for the verification panel.")
        .addChannelOption(option =>
            option
                .setName("channel")
                .setDescription("The verification channel")
                .setRequired(true)
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    new SlashCommandBuilder()
        .setName("panel")
        .setDescription("Send the Pulse FX verification panel.")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    new SlashCommandBuilder()
        .setName("config")
        .setDescription("View the verification bot configuration.")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    new SlashCommandBuilder()
        .setName("reset")
        .setDescription("Reset the verification bot configuration.")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)

].map(command => command.toJSON());

// ======================================================
// REGISTER COMMANDS
// ======================================================

const rest = new REST({ version: "10" }).setToken(TOKEN);

async function registerCommands() {
    try {
        console.log("🔄 Registering slash commands...");

        await rest.put(
            Routes.applicationCommands(CLIENT_ID),
            {
                body: commands
            }
        );

        console.log("✅ Slash commands registered.");
    } catch (error) {
        console.error("❌ Failed to register commands:", error);
    }
}

// ======================================================
// READY
// ======================================================

client.once("ready", async () => {

    console.log("====================================");
    console.log("       PULSE FX VERIFICATION");
    console.log("====================================");
    console.log(`🤖 Logged in as ${client.user.tag}`);
    console.log(`🌐 Servers: ${client.guilds.cache.size}`);
    console.log("====================================");

    client.user.setPresence({
        activities: [
            {
                name: "Pulse FX Verification",
                type: 3
            }
        ],
        status: "online"
    });

    await registerCommands();
});

// ======================================================
// HELPERS
// ======================================================

function getConfig(guildId) {

    let config = db.prepare(`
        SELECT * FROM guild_config
        WHERE guild_id = ?
    `).get(guildId);

    if (!config) {

        db.prepare(`
            INSERT INTO guild_config
            (guild_id, role_id, channel_id)
            VALUES (?, NULL, NULL)
        `).run(guildId);

        config = db.prepare(`
            SELECT * FROM guild_config
            WHERE guild_id = ?
        `).get(guildId);
    }

    return config;
}

// ======================================================
// INTERACTIONS
// ======================================================

client.on("interactionCreate", async interaction => {

    // ==================================================
    // SLASH COMMANDS
    // ==================================================

    if (interaction.isChatInputCommand()) {

        if (!interaction.guild) {
            return interaction.reply({
                content: "❌ This command can only be used inside a server.",
                ephemeral: true
            });
        }

        // ----------------------------------------------
        // SET ROLE
        // ----------------------------------------------

        if (interaction.commandName === "setrole") {

            const role = interaction.options.getRole("role");

            if (role.managed) {
                return interaction.reply({
                    content: "❌ You cannot use a managed/integration role.",
                    ephemeral: true
                });
            }

            const botMember = interaction.guild.members.me;

            if (!botMember) {
                return interaction.reply({
                    content: "❌ I couldn't find my bot member.",
                    ephemeral: true
                });
            }

            if (role.position >= botMember.roles.highest.position) {
                return interaction.reply({
                    content:
                        "❌ I cannot give that role because it is higher than or equal to my highest role.\n\n" +
                        "Move my bot role **above** the verification role.",
                    ephemeral: true
                });
            }

            getConfig(interaction.guild.id);

            db.prepare(`
                UPDATE guild_config
                SET role_id = ?
                WHERE guild_id = ?
            `).run(
                role.id,
                interaction.guild.id
            );

            return interaction.reply({
                content: `✅ Verification role set to ${role}.`,
                ephemeral: true
            });
        }

        // ----------------------------------------------
        // SET CHANNEL
        // ----------------------------------------------

        if (interaction.commandName === "setchannel") {

            const channel = interaction.options.getChannel("channel");

            if (!channel.isTextBased()) {
                return interaction.reply({
                    content: "❌ Please select a text channel.",
                    ephemeral: true
                });
            }

            getConfig(interaction.guild.id);

            db.prepare(`
                UPDATE guild_config
                SET channel_id = ?
                WHERE guild_id = ?
            `).run(
                channel.id,
                interaction.guild.id
            );

            return interaction.reply({
                content: `✅ Verification channel set to ${channel}.`,
                ephemeral: true
            });
        }

        // ----------------------------------------------
        // PANEL
        // ----------------------------------------------

        if (interaction.commandName === "panel") {

            const config = getConfig(interaction.guild.id);

            if (!config.role_id) {
                return interaction.reply({
                    content:
                        "❌ You haven't set a verification role yet.\n\n" +
                        "Use `/setrole @role` first.",
                    ephemeral: true
                });
            }

            if (!config.channel_id) {
                return interaction.reply({
                    content:
                        "❌ You haven't set a verification channel yet.\n\n" +
                        "Use `/setchannel #channel` first.",
                    ephemeral: true
                });
            }

            const channel =
                interaction.guild.channels.cache.get(config.channel_id);

            if (!channel) {
                return interaction.reply({
                    content:
                        "❌ The configured verification channel no longer exists.\n\n" +
                        "Use `/setchannel #channel` again.",
                    ephemeral: true
                });
            }

            const role =
                interaction.guild.roles.cache.get(config.role_id);

            if (!role) {
                return interaction.reply({
                    content:
                        "❌ The configured verification role no longer exists.\n\n" +
                        "Use `/setrole @role` again.",
                    ephemeral: true
                });
            }

            const embed = new EmbedBuilder()
                .setTitle("Welcome to Pulse FX")
                .setDescription(
                    "Click the button below to verify yourself and gain access to the server."
                )
                .setColor(0x5865F2);

            const button = new ButtonBuilder()
                .setCustomId("pulsefx_verify")
                .setLabel("Verify")
                .setEmoji("✅")
                .setStyle(ButtonStyle.Success);

            const row = new ActionRowBuilder()
                .addComponents(button);

            await channel.send({
                embeds: [embed],
                components: [row]
            });

            return interaction.reply({
                content: `✅ Verification panel sent to ${channel}.`,
                ephemeral: true
            });
        }

        // ----------------------------------------------
        // CONFIG
        // ----------------------------------------------

        if (interaction.commandName === "config") {

            const config = getConfig(interaction.guild.id);

            const role = config.role_id
                ? interaction.guild.roles.cache.get(config.role_id)
                : null;

            const channel = config.channel_id
                ? interaction.guild.channels.cache.get(config.channel_id)
                : null;

            const embed = new EmbedBuilder()
                .setTitle("Pulse FX Verification Configuration")
                .setColor(0x5865F2)
                .addFields(
                    {
                        name: "Verification Role",
                        value: role ? `${role}` : "`Not configured`",
                        inline: true
                    },
                    {
                        name: "Verification Channel",
                        value: channel ? `${channel}` : "`Not configured`",
                        inline: true
                    }
                )
                .setTimestamp();

            return interaction.reply({
                embeds: [embed],
                ephemeral: true
            });
        }

        // ----------------------------------------------
        // RESET
        // ----------------------------------------------

        if (interaction.commandName === "reset") {

            getConfig(interaction.guild.id);

            db.prepare(`
                UPDATE guild_config
                SET role_id = NULL,
                    channel_id = NULL
                WHERE guild_id = ?
            `).run(interaction.guild.id);

            return interaction.reply({
                content: "✅ Pulse FX verification configuration has been reset.",
                ephemeral: true
            });
        }
    }

    // ==================================================
    // VERIFY BUTTON
    // ==================================================

    if (
        interaction.isButton() &&
        interaction.customId === "pulsefx_verify"
    ) {

        if (!interaction.guild) {
            return interaction.reply({
                content: "❌ This can only be used inside a server.",
                ephemeral: true
            });
        }

        const config = getConfig(interaction.guild.id);

        if (!config.role_id) {
            return interaction.reply({
                content:
                    "❌ The verification role hasn't been configured yet.",
                ephemeral: true
            });
        }

        const role =
            interaction.guild.roles.cache.get(config.role_id);

        if (!role) {
            return interaction.reply({
                content:
                    "❌ The verification role no longer exists. Please contact an administrator.",
                ephemeral: true
            });
        }

        const member = interaction.member;

        // Already verified
        if (member.roles.cache.has(role.id)) {

            return interaction.reply({
                content: "✅ You are already verified!",
                ephemeral: true
            });
        }

        // Check bot permissions
        const botMember = interaction.guild.members.me;

        if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {

            return interaction.reply({
                content:
                    "❌ I don't have permission to manage roles. Please contact an administrator.",
                ephemeral: true
            });
        }

        // Check hierarchy
        if (role.position >= botMember.roles.highest.position) {

            return interaction.reply({
                content:
                    "❌ I cannot give you the verification role because my bot role is not high enough.\n\n" +
                    "An administrator needs to move my bot role above the verification role.",
                ephemeral: true
            });
        }

        try {

            await member.roles.add(
                role,
                "Pulse FX verification"
            );

            return interaction.reply({
                content:
                    "✅ **Verification successful!**\n\n" +
                    "Welcome to **Pulse FX**!",
                ephemeral: true
            });

        } catch (error) {

            console.error("Verification error:", error);

            return interaction.reply({
                content:
                    "❌ I couldn't give you the verification role. Please contact an administrator.",
                ephemeral: true
            });
        }
    }
});

// ======================================================
// ERROR HANDLING
// ======================================================

process.on("unhandledRejection", error => {
    console.error("Unhandled promise rejection:", error);
});

process.on("uncaughtException", error => {
    console.error("Uncaught exception:", error);
});

// ======================================================
// LOGIN
// ======================================================

client.login(TOKEN);