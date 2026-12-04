export const redirectToPaystackCheckout = (authorizationUrl: string) => {
  window.location.assign(authorizationUrl);
};
