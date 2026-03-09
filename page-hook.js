(() => {
  const EVENT_NAME = "__xfriends_api_capture";

  function dispatch(detail) {
    window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail }));
  }

  function walk(node, visit, seen = new WeakSet()) {
    if (!node || typeof node !== "object" || seen.has(node)) {
      return;
    }
    seen.add(node);
    visit(node);
    if (Array.isArray(node)) {
      node.forEach((item) => walk(item, visit, seen));
      return;
    }
    Object.values(node).forEach((value) => walk(value, visit, seen));
  }

  function buildUser(legacy, source) {
    if (!legacy || !legacy.screen_name) {
      return null;
    }
    return {
      handle: legacy.screen_name,
      displayName: legacy.name || "",
      bio: legacy.description || "",
      followerCount: legacy.followers_count ?? null,
      followingCount: legacy.friends_count ?? null,
      profileUrl: location.origin + "/" + legacy.screen_name,
      avatarUrl: legacy.profile_image_url_https || legacy.profile_image_url || "",
      source
    };
  }

  function extractUsers(payload, url) {
    const users = [];
    const emitted = new Set();
    walk(payload, (node) => {
      let user = null;
      if (node?.legacy?.screen_name) {
        user = buildUser(node.legacy, "legacy");
      } else if (node?.core?.user_results?.result?.legacy?.screen_name) {
        user = buildUser(node.core.user_results.result.legacy, "core.user_results");
      } else if (node?.user_results?.result?.legacy?.screen_name) {
        user = buildUser(node.user_results.result.legacy, "user_results");
      }
      if (user && !emitted.has(user.handle.toLowerCase())) {
        emitted.add(user.handle.toLowerCase());
        users.push(user);
      }
    });
    if (users.length) {
      dispatch({ url, users });
    }
  }

  const originalFetch = window.fetch;
  window.fetch = async function (...args) {
    const response = await originalFetch.apply(this, args);
    try {
      const url = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
      if (url.includes("/graphql/") || url.includes("/UserByScreenName") || url.includes("/Following") || url.includes("/Followers")) {
        response.clone().json().then((data) => extractUsers(data, url)).catch(() => {});
      }
    } catch (error) {
      void error;
    }
    return response;
  };

  const originalOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__xfriends_url = url;
    return originalOpen.call(this, method, url, ...rest);
  };

  const originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener("load", function () {
      try {
        const url = String(this.__xfriends_url || "");
        if (!url.includes("/graphql/") && !url.includes("/Following") && !url.includes("/Followers")) {
          return;
        }
        const contentType = this.getResponseHeader("content-type") || "";
        if (!contentType.includes("application/json")) {
          return;
        }
        const data = JSON.parse(this.responseText);
        extractUsers(data, url);
      } catch (error) {
        void error;
      }
    });
    return originalSend.apply(this, args);
  };
})();
