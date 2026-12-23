export type PublicInformation = {
  path: string;
  label: string;
  title: string;
  sections: { title: string; paragraphs: string[]; steps?: string[] }[];
};

// Owner-supplied placeholders, not verified legal identity or mailbox delivery.
export const publicContact = {
  operator: "MTX Apps",
  email: "support@nomarion.com",
  status: "placeholder",
} as const;

export const publicInformation: PublicInformation[] = [
  {
    path: "/privacy",
    label: "Privacy",
    title: "Privacy notice",
    sections: [
      {
        title: "Information you choose to save",
        paragraphs: [
          "Nomarion uses account email, profile, household membership and invitations to provide accounts and control access. Finance, Home, Notes and Health store the information you choose to enter.",
          "Saved Finance profiles, recurring transactions, Home records and Notes are shared with members of the relevant household. Only the owner can change a Finance schedule. Deleting it clears the financial details. Identifiers and a version number remain until membership ends to prevent duplicate retries. Notes keep revision history. Health starts private to its adult owner; only named household members granted view or manage access can use it. Household administrators have no automatic Health access.",
        ],
      },
      {
        title: "Luna and service providers",
        paragraphs: [
          "Supabase provides accounts, database storage and realtime services. Cloudflare hosts the site and operates the Luna gateway. When you use Luna, OpenAI processes messages, selected attachments and saved household/Finance context, including member information and saved financial profiles.",
          "Recurring transactions and Health records are not automatically sent to Luna. Sensitive information you type or attach yourself can still be included. Review what you send. AI answers can be wrong, and proposed Finance changes require your confirmation.",
          "The authentication email and support providers, processing locations, provider retention and backup periods are pending verification. No promise of zero provider retention is made.",
        ],
      },
      {
        title: "Information on your device",
        paragraphs: [
          "The browser remembers your session, theme and selected household. Unsaved Notes drafts use browser storage for recovery on the same device. Recovery expires after seven days; expired drafts are removed when accessed. Saving, discarding, signing out or switching accounts also clears applicable drafts.",
          "Browser draft storage is not encrypted by Nomarion or backed up across devices. Unsaved Finance and Health drafts stay in memory and can be lost when you leave or reload. Downloaded exports remain under your control.",
        ],
      },
      {
        title: "Your records and deletion",
        paragraphs: [
          "You can correct records in the app. Health owners can export their profile, revoke sharing or delete the profile. Whole-account deletion removes the account, its Finance profiles and recurring schedules, and private Health and Luna data. Shared Notes and Home history can remain for other household members, including text that may identify you and opaque audit identifiers.",
          "Deletion cannot recall downloaded copies. Retention for provider backups, logs, support requests and remaining shared records, regional rights procedures and whole-app age eligibility still require approval. These draft notices are not a completed regional privacy policy.",
        ],
      },
    ],
  },
  {
    path: "/terms",
    label: "Terms",
    title: "Terms of use",
    sections: [
      {
        title: "Using Nomarion",
        paragraphs: [
          "Nomarion is an invitation-based household organizer. Protect your account and only upload information you have authority to use or share. Do not use another person's credentials, bypass access controls or disrupt the service.",
          "Household members can access shared Finance profiles, Home records and Notes. Share invitations only with intended recipients. Health permissions are separate and specific to named people.",
        ],
      },
      {
        title: "Planning and personal records",
        paragraphs: [
          "Health is an adult personal-record organizer, not a diagnosis, treatment or emergency monitoring service. Finance scenarios use simplified assumptions and are not guarantees or personalized professional advice. Luna can make mistakes; verify its output before relying on it.",
          "Keep copies of information you need. Unsaved work can be lost. Purchases are unavailable in the current pilot.",
        ],
      },
      {
        title: "Terms awaiting approval",
        paragraphs: [
          "Whole-app eligibility, content permissions, service availability, termination and appeal, consumer rights, liability, governing law, dispute procedures and change notices remain under review. There is no effective date or finalized agreement for these draft terms.",
        ],
      },
    ],
  },
  {
    path: "/support",
    label: "Support",
    title: "How can we help?",
    sections: [
      {
        title: "Sign-in and invitations",
        paragraphs: [
          "Use the password-reset option on the sign-in page if you cannot remember your password. If your invitation has expired, ask a household administrator for a new one. Email delivery verification is still pending.",
        ],
      },
      {
        title: "Trouble saving",
        paragraphs: [
          "Keep the screen open while retrying a save. Avoid clearing browser storage if you need an unsaved Notes draft. Record the error text and approximate time without including private household content.",
        ],
      },
      {
        title: "Contact safely",
        paragraphs: [
          "Include what you were trying to do, your app or browser version, the approximate time and error text. Do not send passwords, invitation links, recovery codes, access tokens or private financial or health records. Support will never need your password or recovery code.",
          "The contact below is a placeholder; mailbox monitoring and response expectations are not yet verified. Nomarion does not provide emergency monitoring or medical support.",
        ],
      },
    ],
  },
  {
    path: "/delete-account",
    label: "Deletion help",
    title: "Delete your account",
    sections: [
      {
        title: "Account deletion steps",
        paragraphs: [
          "Use Account & households to delete your whole account. Review what is removed and what remains before continuing.",
        ],
        steps: [
          "Sign in and open Account & households.",
          "If you are the only administrator of a household with other members, appoint another administrator first.",
          "Under Delete account, enter your password and type DELETE MY ACCOUNT.",
          "Choose Permanently delete account. If an error appears, follow its instructions; do not assume deletion succeeded. A lost network response can leave the result uncertain.",
        ],
      },
      {
        title: "What is removed and what remains",
        paragraphs: [
          "Deletion removes your account, your Finance profiles and recurring schedules, and private Health and Luna records. Households where you are the only member are removed. Shared households with other members remain, along with shared Notes and Home history. Former actor identifiers no longer resolve to your deleted profile, but shared text may still identify you.",
          "Downloaded or shared exports cannot be recalled. Provider backup, log and other retention details are pending approval. Deleting only a Health profile or Luna conversation does not delete your whole account.",
        ],
      },
      {
        title: "If you cannot sign in",
        paragraphs: [
          "Start with password recovery. The support/privacy contact below is a placeholder until delivery, monitoring and a secure identity-verification procedure are confirmed. Never send your password or recovery code.",
        ],
      },
    ],
  },
];
