let pending: { briefGrant: string; noticeVersion: string } | undefined;

export function stageBriefGrant(briefGrant: string, noticeVersion: string) {
  pending = { briefGrant, noticeVersion };
}

export function takeBriefGrant() {
  const grant = pending;
  pending = undefined;
  return grant;
}
