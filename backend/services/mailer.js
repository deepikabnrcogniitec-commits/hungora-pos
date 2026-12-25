const nodemailer = require('nodemailer');
const env = require('../config/env');

const configured = () => Boolean(env.smtp.host && env.smtp.from);
let transport;

const sendMail = async ({ to, subject, text, html }) => {
  if (!configured()) return false;
  transport ||= nodemailer.createTransport({
    host: env.smtp.host, port: env.smtp.port, secure: env.smtp.port === 465, ...(env.smtp.user && { auth: { user: env.smtp.user, pass: env.smtp.pass } }),
  });
  await transport.sendMail({ from: env.smtp.from, to, subject, text, html });
  return true;
};

module.exports = { sendMail, mailConfigured: configured };
