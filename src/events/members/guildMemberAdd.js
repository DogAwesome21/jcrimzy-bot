"use strict";

const { withBrandAssets } = require("../../../brand-assets");
const config = require("../../config/index");
const { addInviteCount, inviteCache } = require("../../features/invites/invites");
const { sendActionLog } = require("../../services/actionLog");
const { createCoolEmbed } = require("../../utils/embeds");
const { COLORS } = require("../../constants/colors");

module.exports = {
  name: "guildMemberAdd",
  once: false,
  async execute(client, member) {
    const welcomeChannel = await member.guild.channels
      .fetch(config.welcomeChannelId)
      .catch(() => null);
    if (welcomeChannel && welcomeChannel.isTextBased()) {
      const welcomeEmbed = createCoolEmbed({
        color: COLORS.brand,
        title: "🔥 Welcome to Jcrimzy Events",
        description:
          "Please look around and thanks for joining us.\nIf you need help, our team is always around.\nEnjoy your stay!",
        thumbnail: member.user.displayAvatarURL({ size: 256 }),
        image: config.welcomeBannerUrl
      });
      await welcomeChannel
        .send(
          withBrandAssets({
            content: `<@${member.id}>`,
            embeds: [welcomeEmbed],
            allowedMentions: { users: [member.id] }
          })
        )
        .catch(() => null);
    }

    let inviterLabel = "Unknown";
    try {
      const oldSnapshot = inviteCache.get(member.guild.id) || new Map();
      const invites = await member.guild.invites.fetch();
      let matchedInvite = null;

      invites.forEach((invite) => {
        const oldUses = oldSnapshot.get(invite.code) || 0;
        if ((invite.uses || 0) > oldUses && !matchedInvite) {
          matchedInvite = invite;
        }
      });

      const newSnapshot = new Map();
      invites.forEach((invite) => newSnapshot.set(invite.code, invite.uses || 0));
      inviteCache.set(member.guild.id, newSnapshot);

      if (matchedInvite && matchedInvite.inviter) {
        inviterLabel = `<@${matchedInvite.inviter.id}>`;
        addInviteCount(member.guild.id, matchedInvite.inviter.id, 1);
      }
    } catch (error) {
      console.error("Invite tracking failed on join:", error);
    }

    await sendActionLog({
      guild: member.guild,
      type: "join",
      executor: member.user,
      title: "Member Joined",
      description: `${member} joined the server.`,
      thumbnail: member.user.displayAvatarURL({ size: 256 }),
      fields: [
        { name: "Member", value: `${member.user.tag} \`${member.id}\``, inline: true },
        {
          name: "Account Created",
          value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>${
            Date.now() - member.user.createdTimestamp < 7 * 86400000 ? " (new account)" : ""
          }`,
          inline: true
        },
        { name: "Member Count", value: String(member.guild.memberCount), inline: true },
        { name: "Invited By", value: inviterLabel, inline: true }
      ]
    });
  }
};
