/**
 * What the web bundle budgets measure (scripts/check-web-bundle-budgets.mjs), separated from
 * reading the build so it can be tested against fixture manifests.
 *
 * - initialJavaScriptGzip / initialCssGzip: the entry chunk and everything it statically imports.
 * - ownerRouteGzip: everything opening the owner app downloads beyond the initial page, meaning
 *   its chunk plus every chunk it statically imports that the initial page has not loaded.
 *   Measuring the owner chunk alone would let a split that merely moves code into a sibling eager
 *   chunk "pass" without saving the user a byte.
 */
export function measureWebBundles(manifest, gzipBytes) {
  const { initialFiles, ownerRouteJavaScript } = webBundleFiles(manifest);
  const sum = (files) => files.reduce((total, file) => total + gzipBytes(file), 0);
  return {
    initialJavaScriptGzip: sum([...initialFiles].filter((file) => file.endsWith(".js"))),
    initialCssGzip: sum([...initialFiles].filter((file) => file.endsWith(".css"))),
    ownerRouteGzip: sum(ownerRouteJavaScript)
  };
}

/**
 * Libraries deliberately kept out of the initial page and the owner route because they are large
 * and only needed after the person acts. Each is recognised by text only its code contains. A new
 * static import of one would otherwise slip the whole library back into every load, and the
 * budgets have room to absorb it without a visible error.
 */
export const deferredWebLibraries = [
  {
    name: "libphonenumber-js",
    // A key of its country metadata, the bulk of its size.
    marker: "country_calling_codes",
    loadVia: "loadPhoneTools() in apps/web/src/phone-tools-loader.ts"
  }
];

/**
 * The initial-page and owner-route files that contain a deferred library, as messages; empty when
 * none does. Lazy chunks may hold them: that is where they belong. Also a message when a library's
 * marker is in no built file at all, since the check would then be blind.
 */
export function findEagerlyLoadedDeferredLibraries(manifest, readText) {
  const { initialFiles, ownerRouteJavaScript } = webBundleFiles(manifest);
  const eager = [
    ...[...initialFiles]
      .filter((file) => file.endsWith(".js"))
      .map((file) => ({ file, where: "the initial page" })),
    ...ownerRouteJavaScript.map((file) => ({ file, where: "the owner route" }))
  ];
  const built = [
    ...new Set(
      Object.values(manifest)
        .map((item) => item.file)
        .filter((file) => file.endsWith(".js"))
    )
  ];
  return deferredWebLibraries.flatMap((library) => {
    // The app still uses every listed library. A marker found nowhere means its code changed (an
    // upgrade renamed the text) and this check would pass forever without looking at anything.
    if (!built.some((file) => readText(file).includes(library.marker))) {
      return [
        `${library.name}: its marker "${library.marker}" is in no built file. Update deferredWebLibraries in scripts/web-bundle-measurements.mjs.`
      ];
    }
    return eager
      .filter(({ file }) => readText(file).includes(library.marker))
      .map(
        ({ file, where }) =>
          `${library.name} is in ${where} (${file}). Load it on demand with ${library.loadVia}.`
      );
  });
}

/** The JavaScript files opening the owner app downloads beyond the initial page. */
export function ownerRouteJavaScriptFiles(manifest) {
  return webBundleFiles(manifest).ownerRouteJavaScript;
}

function webBundleFiles(manifest) {
  const chunks = Object.values(manifest);
  const entry = chunks.find((item) => item.isEntry);
  if (!entry) throw new Error("The web build manifest has no entry chunk.");
  const ownerRoute = chunks.find(
    (item) => item.src?.endsWith("src/GrogoniApplication.tsx") || item.name === "GrogoniApplication"
  );
  // Without this, a renamed or missing owner chunk would measure 0 and pass every budget.
  if (!ownerRoute) throw new Error("The web build manifest has no GrogoniApplication chunk.");

  const staticFiles = (chunk) => {
    const files = new Set();
    const visit = (item) => {
      if (files.has(item.file)) return;
      files.add(item.file);
      for (const css of item.css ?? []) files.add(css);
      for (const key of item.imports ?? []) {
        if (manifest[key]) visit(manifest[key]);
      }
    };
    visit(chunk);
    return files;
  };
  const initialFiles = staticFiles(entry);
  const ownerFiles = staticFiles(ownerRoute);
  return {
    initialFiles,
    ownerRouteJavaScript: [...ownerFiles].filter(
      (file) => file.endsWith(".js") && !initialFiles.has(file)
    )
  };
}
