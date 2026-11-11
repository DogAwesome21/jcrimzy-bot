"use strict";

const { EmbedBuilder } = require("discord.js");
const config = require("../../config/index");
const { COLORS } = require("../../constants/colors");

const createRulesEmbeds = () => {
  const baseColor = COLORS.brand;

  const embedOne = new EmbedBuilder()
    .setColor(baseColor)
    .setTitle("📜 SERVER RULES (1/3)")
    .setThumbnail(config.rulesThumbnailUrl)
    .setDescription(
      [
        "### 1. Respect Everyone",
        "Treat all members with respect. Harassment, bullying, discrimination, or targeting users is not allowed.",
        "",
        "**Punishment:**",
        "1st Offense - Warning",
        "2nd Offense - Strike",
        "3rd Offense - Mute (1-24h)",
        "Repeated - Ban",
        "",
        "### 2. No Hate Speech or Slurs",
        "Racism, slurs, threats, extremist content, or hateful speech is strictly prohibited.",
        "",
        "**Punishment:**",
        "Immediate Strike + Mute",
        "Severe cases -> Immediate Ban",
        "",
        "### 3. English Only",
        "Use English in public channels so moderation can properly monitor conversations.",
        "",
        "**Punishment:**",
        "Warning -> Strike if repeated",
        "",
        "### 4. Keep Content Safe For Work",
        "No NSFW, gore, sexual content, or disturbing media.",
        "",
        "**Punishment:**",
        "Strike + Message Removal",
        "Severe content -> Immediate Ban",
        "",
        "### 5. No Spam or Flooding",
        "Do not spam messages, emojis, reactions, copypastas, or excessive pings.",
        "",
        "**Punishment:**",
        "Warning -> Strike -> Mute",
        "",
        "### 6. No Advertising or Self-Promotion",
        "Advertising servers, socials, services, or products is not allowed unless approved by staff.",
        "",
        "**Punishment:**",
        "Message deletion + Strike",
        "Repeated -> Mute or Ban"
      ].join("\n")
    )
    .setFooter({ text: "Jcrimzy Events Rules • Main Section" });

  const embedTwo = new EmbedBuilder()
    .setColor(baseColor)
    .setTitle("📜 SERVER RULES (2/3)")
    .setDescription(
      [
        "### 7. No Unsolicited DMs",
        "Do not DM members from this server without their permission.",
        "",
        "**Punishment:**",
        "Warning -> Strike -> Ban if harassment occurs",
        "",
        "### 8. Stay On Topic",
        "Use the correct channels and keep discussions relevant.",
        "",
        "**Punishment:**",
        "Warning -> Strike if repeated",
        "",
        "### 9. No Misinformation or Impersonation",
        "Do not spread false information or impersonate staff, creators, or other members.",
        "",
        "**Punishment:**",
        "Strike -> Ban if malicious",
        "",
        "### 10. No Political / Religious Debate",
        "To keep the community peaceful, discussions about politics, religion, or controversial social topics are not allowed.",
        "",
        "**Punishment:**",
        "Warning -> Strike",
        "",
        "### 11. No Loophole Abuse",
        "Attempting to bypass rules, exploit moderation gaps, or argue technicalities will be treated as breaking the rule itself.",
        "",
        "**Punishment:**",
        "Strike",
        "",
        "### 12. Follow Discord TOS",
        "All members must follow the **Discord Terms of Service and Community Guidelines**.",
        "",
        "**Punishment:**",
        "Immediate Ban if violated.",
        "",
        "# ⚖️ STRIKE SYSTEM",
        "To keep moderation fair, the server uses a strike system.",
        "",
        "**1 Strike**",
        "• Official warning",
        "• Logged by staff",
        "",
        "**2 Strikes**",
        "• Temporary mute (1-24 hours)",
        "",
        "**3 Strikes**",
        "• Temporary ban (1-7 days)",
        "",
        "**4 Strikes**",
        "• Permanent ban",
        "",
        "⚠️ Severe violations may **skip the strike system** and result in immediate bans.",
        "",
        "Strikes may expire after **30 days of good behavior**."
      ].join("\n")
    )
    .setFooter({ text: "Jcrimzy Events Rules • Strike Policy" });

  const embedThree = new EmbedBuilder()
    .setColor(baseColor)
    .setTitle("📜 SERVER RULES (3/3)")
    .setDescription(
      [
        "# 👮 STAFF RULES",
        "Staff are expected to uphold a higher standard.",
        "",
        "### Staff Conduct",
        "• Treat all members fairly and respectfully",
        "• Do not abuse permissions or power",
        "• Do not punish users out of personal bias",
        "• Always explain punishments when possible",
        "",
        "### Professional Behavior",
        "• Staff must remain calm during conflicts",
        "• Do not argue with members publicly",
        "• Handle reports professionally",
        "",
        "### Privacy",
        "• Do not leak private information, staff chats, or moderation logs.",
        "",
        "### Accountability",
        "• Staff actions may be reviewed by higher staff/owners.",
        "",
        "**Staff Abuse Punishment:**",
        "Warning -> Role removal -> Staff ban",
        "",
        "# 🛡️ ADDITIONAL DISCOVERY RULES",
        "These rules help keep the server eligible for Discord Discovery.",
        "",
        "• No raids or coordinated spam",
        "• No selling illegal services",
        "• No harmful or extremist communities",
        "• No doxxing or sharing personal information",
        "",
        "**Punishment:** Immediate Ban",
        "",
        "# ⚠️ FINAL NOTE",
        "Staff have the right to take action when behavior harms the community, even if it is not explicitly listed above.",
        "",
        "If you believe a punishment was unfair, **open a ticket instead of arguing in chat.**"
      ].join("\n")
    )
    .setFooter({ text: "Jcrimzy Events Rules • Staff & Discovery" });

  return [embedOne, embedTwo, embedThree];
};

const createPartnershipEmbed = () =>
  new EmbedBuilder()
    .setColor(COLORS.brand)
    .setTitle("🤝 Partnership Guidelines")
    .setThumbnail(config.rulesThumbnailUrl)
    .setDescription(
      [
        "# Partnership Requirements",
        "",
        "Partnerships are intended to connect communities and help both servers grow. To keep things fair and organised, please read the requirements below before requesting or posting a partnership.",
        "",
        "## 📊 Minimum Server Requirements",
        "",
        "Your server must:",
        "",
        "• Have **200+ real members**",
        "• Be **active and moderated**",
        "• Follow **Discord Terms of Service & Community Guidelines**",
        "• Not contain **NSFW, hateful, or illegal content**",
        "• Have a **clear rules system and moderation team**",
        "",
        "Servers that appear inactive, botted, or poorly moderated may be declined.",
        "",
        "## 📢 Partner Ping Tiers",
        "",
        "To prevent excessive pings, partner pings are limited by server size.",
        "",
        "**@everyone**",
        "• Allowed for servers with **2000+ members**",
        "",
        "**@here**",
        "• Allowed for servers with **1400+ members**",
        "",
        "**<@&1437108291489763358>**",
        "• Allowed for servers with **600+ members**",
        "",
        "**No Ping**",
        "• Allowed for **all partner servers**",
        "",
        "Abusing ping roles may result in partnership removal or blacklist.",
        "",
        "## 📣 Promotion Expectations",
        "",
        "Partnerships should benefit both communities.",
        "",
        "Partner servers should:",
        "",
        "• List our server in their **partnerships or affiliates channel**",
        "• Keep the invite **accessible to their members**",
        "• Allow event or community promotion when appropriate",
        "",
        "If our server is removed from your partner list, the partnership here may also be removed.",
        "",
        "## 📢 Paid Partner Advertisement",
        "",
        "A new way of partnering with us without needing a minimum member count!",
        "",
        "**@everyone**",
        "• This paid ping costs **$20**",
        "",
        "**@here**",
        "• This paid ping costs **$10**",
        "",
        "## ⚠️ Restrictions",
        "",
        "The following servers are **not eligible for partnerships**:",
        "",
        "• NSFW servers",
        "• Scam / crypto / advertising hubs",
        "• Raid communities",
        "• Hate or extremist communities",
        "• Servers violating Discord policies",
        "",
        "## 📬 Requesting a Partnership",
        "",
        "If your server meets the requirements, open a **partnership ticket**.",
        "",
        "Staff reserve the right to **accept or decline partnerships** to maintain server quality.",
      ].join("\n")
    )
    .setFooter({ text: "Jcrimzy Events Partnerships" });

module.exports = { createRulesEmbeds, createPartnershipEmbed };
