/** Turns a Postgres/Supabase error into a message that is safe and useful to show to a user. */
export function dbError(e: { code?: string; message?: string }): string {
  const msg = e.message ?? "";
  switch (e.code) {
    case "42501":
      return "You don't have permission to do that.";
    case "23505":
      return "That already exists (a name, bed or number is already used). Choose a different one.";
    case "23P01":
      return "That bed is already taken for those dates, or the resident already has a bed.";
    case "23503":
      return "That item no longer exists. Refresh the page and try again.";
    case "23514":
    case "22023":
      // Our own rule messages are written for people. Raw constraint messages are not.
      return msg && !/violates|constraint|violating/i.test(msg) ? msg : "That value isn't allowed.";
    case "22007":
    case "22008":
      return "That date is not valid";
    case "22P02":
      return "One of the values is not in the right format.";
    default:
      return "Something went wrong. Please try again.";
  }
}
