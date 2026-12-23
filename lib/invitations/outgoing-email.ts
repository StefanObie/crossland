export const INVITES_FROM = {
  address: "invites@crossland.co.za",
  name: "Crossland Biathlon",
};

export interface OutgoingEmail {
  to: string;
  replyTo: string;
  subject: string;
  html: string;
  text: string;
}
