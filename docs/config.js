window.CONFIG = {
  // Your Amazon Associates tracking ID, for example "yourname-20".
  // While this is empty the book links still work, but they carry no tag and
  // the affiliate disclosure stays hidden.
  amazonTag: "conduitapp-20",
  // The same for the Android app. Amazon approves apps separately, and only once they are in the store, so leave this
  // empty until it has approved yours and given it an ID; then fill it in and send Google Play an update.
  amazonTagInApp: "",
  amazonHost: "https://www.amazon.com",

  // Where landings are counted: one public counter per philosopher, plus "all". Only visits to "site" count,
  // so trying the quiz on your own computer changes nothing. Remove this block to stop counting.
  counter: { url: "https://abacus.jasoncameron.dev", space: "b9fb1e92f4bd9b0339ca", site: "brain-camp.github.io" },

  // Shown at the foot of the page when filled in: "Made by ... Spotted a mistake? Write to ..."
  madeBy: "",
  contact: ""
};
