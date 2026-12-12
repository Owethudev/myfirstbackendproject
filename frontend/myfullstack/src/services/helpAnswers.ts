// Curated from the public chatbot-knowledge guides and current Help Centre.
// Only this visitor-facing subset is bundled; no account data or API calls.
type HelpAnswer = {
  question: string;
  answer: string;
  href: string;
  linkLabel: string;
  match: RegExp;
};

const answers: HelpAnswer[] = [
  { question: "Can I browse as a guest?", answer: "Yes. Choose Browse as a guest on the sign-in screen. You can browse public projects, events, groups and Tech Jobs. Sign in to post, comment, save a project or request to join a group.", href: "/faq", linkLabel: "Read the FAQs", match: /\b(guest|without (an? )?account|without (logging|signing) in|no account)\b/ },
  { question: "How do I reset my password?", answer: "Choose Forgot password on the sign-in page. Enter the email linked to your account and follow the reset link if it arrives. If the link expired, request a new one. SNPL PORT does not confirm whether an email is registered.", href: "/faq", linkLabel: "Read the password reset FAQ", match: /\b(forgot(ten)?|reset|forgot my|lost my)\b.{0,35}\bpassword\b|\bpassword reset\b/ },
  { question: "How do I verify my email?", answer: "Open the verification link sent when you signed up, then sign in. If you can't find it, check spam and make sure you registered with the correct address. Support can help if you're still stuck.", href: "/support", linkLabel: "See support contacts", match: /\b(verif\w+|confirm\w+|activation)\b.{0,35}\b(email|account|link)\b|\b(email|account|link)\b.{0,35}\b(verif\w+|confirm\w+|activation)\b/ },
  { question: "How do I sign up?", answer: "Choose Sign up and enter a username, email and password. Follow the verification link sent to your email before signing in.", href: "/", linkLabel: "Open SNPL PORT", match: /\b(sign ?up|register|create (an? |my )?account)\b/ },
  { question: "How do I post a project?", answer: "Sign in, open the Feed and select the plus button. Add your project name, description and portfolio link, then publish it.", href: "/support/blog", linkLabel: "Read the getting-started guide", match: /\b(publish|share|add|upload|create|post)\b.{0,30}\b(projects?|portfolios?)\b/ },
  { question: "Where are my saved projects?", answer: "Sign in and open Saved projects from the Feed. To add a project, use the bookmark button on its card. Removing a bookmark does not delete the original project.", href: "/faq", linkLabel: "Read the saved projects FAQ", match: /\b(bookmark\w*|saved projects?|save (a |my |this )?project)\b/ },
  { question: "Where can I find events?", answer: "Choose Events in the navigation to see upcoming events. Guests can browse; sign in to publish an event.", href: "/events", linkLabel: "Browse Events", match: /\b(events?)\b/ },
  { question: "Can guests read comments?", answer: "Guests can read comments on visible project posts. Sign in to add a comment. You can edit or delete your own comments.", href: "/support/blog", linkLabel: "Read the project guide", match: /\b(comment\w*)\b/ },
  { question: "How do I join a group?", answer: "Open Groups, choose a public group and sign in to request to join. The owner reviews the request. If you receive an invitation, accepting it does not require another owner approval.", href: "/groups", linkLabel: "Discover Groups", match: /\b(join\w*|membership|invit\w*)\b.{0,35}\bgroups?\b|\bgroups?\b.{0,35}\b(join\w*|membership|invit\w*)\b/ },
  { question: "Are group contributions real payments?", answer: "No. Group contributions are simulated in Paystack TEST mode. Group balances are virtual records, not real money. Never enter real card details in the test checkout.", href: "/groups", linkLabel: "Open Groups", match: /\b(contribut\w*|paystack|real money|real payments?|virtual balance)\b/ },
  { question: "How do I find tech jobs?", answer: "Open Tech Jobs and use View on Jobicy on a listing. Check the hiring region and requirements before applying. SNPL PORT does not collect applications or CVs and does not pull from LinkedIn.", href: "/tech-jobs", linkLabel: "Browse Tech Jobs", match: /\b(tech jobs?|jobs?|internships?|jobicy|linkedin|apply for work)\b/ },
  { question: "Can I replay the welcome tour?", answer: "Yes. Open the welcome tour link. If you're signed out, sign in or choose Browse as a guest to start.", href: "/?tour=1", linkLabel: "Replay the welcome tour", match: /\b(tour|onboarding|walkthrough)\b/ },
  { question: "How can I get in touch?", answer: "The Support page has email links for reporting a bug, requesting a feature, leaving a review or contacting the team. Never include passwords, verification codes or payment details.", href: "/support", linkLabel: "See support contacts", match: /\b(contact|support|report (a )?bug|suggest (a )?feature|feature request|leave (a )?review)\b/ },
];

export const suggestedHelpQuestions = [answers[1].question, answers[5].question, answers[10].question];

const fallback = {
  answer: "I don’t have a verified answer for that. Try asking one question about using SNPL PORT, check the FAQs, or contact Support for anything account-specific.",
  href: "/faq",
  linkLabel: "Read the FAQs",
};

export function answerHelpQuestion(question: string) {
  const normalized = question.normalize("NFKC").slice(0, 240).trim().toLowerCase().replace(/[’']/g, "");
  if (/@|\b(api key|verification code|card number|admin password)\b|\b(is|was|check) my (email|account)\b/.test(normalized)) {
    return {
      answer: "I can’t check accounts or handle private details. Please don’t share passwords, email addresses, codes or payment details here.",
      href: "/support",
      linkLabel: "See support contacts",
    };
  }
  const exact = answers.find(({ question }) => question.toLowerCase() === normalized);
  if (exact) return exact;
  const matches = answers.filter(({ match }) => match.test(normalized));
  return matches.length === 1 ? matches[0] : fallback;
}
