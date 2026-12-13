const guid = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
const stage = "stage=(?:WAITING|APPROVED|REJECTED)";
const campaignId = `campaignId=${guid}`;
const participationList = new RegExp(
  `^/account/participation(?:\\?(?:${campaignId}(?:&${stage})?|${stage}(?:&${campaignId})?))?$`, "i",
);
const participationDetails = new RegExp(
  `^/account/participation/${guid}(?:#(?:my-schedule|schedule-[0-9]{4}-[0-9]{2}-[0-9]{2}|activity-${guid}))?$`, "i",
);

export function isPublicReturnPath(path: string) {
  return /^\/chien-dich\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(path) ||
    path === "/account/saved" || path === "/account/file-incidents" ||
    participationList.test(path) || participationDetails.test(path) ||
    /^\/chien-dich\/[a-f0-9-]{36}\?tham-gia=(ung-ho(&donation=[a-f0-9-]{36})?|hien-vat)$/i.test(path) ||
    /^\/notifications\/open\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(path) ||
    /^\/account\/(history(\?(registration|removal)=[a-f0-9-]{36})?|payments(\?(payment|pledge)=[a-f0-9-]{36})?)$/i.test(path);
}

export function protectedReturnPath(pathname: string, search: string, hash: string) {
  const path = pathname + search;
  return hash && participationDetails.test(path + hash) ? path + hash : path;
}
