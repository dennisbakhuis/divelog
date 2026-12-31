/**
 * Generated from the backend's OpenAPI document by scripts/api-types.mjs. Do not edit.
 * Regenerate with `pnpm types` (or `make types`); CI runs `pnpm types:check`.
 * Hand-written names that components import live in ./types.ts.
 */

export interface paths {
  '/api/v1/version': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Version
     * @description ``version`` of the build, ``format`` of the data it reads, ``api`` of this interface.
     */
    get: operations['version_api_v1_version_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/dive/stats': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Dive Stats */
    get: operations['dive_stats_api_v1_dive_stats_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/dive/summary': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Dive Summary */
    get: operations['dive_summary_api_v1_dive_summary_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/dive/timeline': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Dive Timeline
     * @description Front-page timeline: public dives per year and the latest one to link to.
     */
    get: operations['dive_timeline_api_v1_dive_timeline_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/dive/dives': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** List Dives */
    get: operations['list_dives_api_v1_dive_dives_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/dive/dives/{number}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Get Dive */
    get: operations['get_dive_api_v1_dive_dives__number__get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/dive/sign/{token}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Sign Page
     * @description The dive a mailed sign link opens, for that buddy and no session, private dives too.
     *
     *     Looking never spends the link. 410 when it is unknown or expired, or its buddy is no
     *     longer on the dive.
     */
    get: operations['sign_page_api_v1_dive_sign__token__get'];
    put?: never;
    /**
     * Sign Dive
     * @description Store the buddy's note on the dive and spend the link: 409 once it was used.
     *
     *     The owner is mailed after the answer went out.
     */
    post: operations['sign_dive_api_v1_dive_sign__token__post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/dive/sites': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** List Sites */
    get: operations['list_sites_api_v1_dive_sites_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/dive/sites/{slug}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Get Site */
    get: operations['get_site_api_v1_dive_sites__slug__get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/dive/regions': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** List Regions */
    get: operations['list_regions_api_v1_dive_regions_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/dive/regions/{region_id}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Get Region */
    get: operations['get_region_api_v1_dive_regions__region_id__get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/dive/trips': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** List Trips */
    get: operations['list_trips_api_v1_dive_trips_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/dive/trips/{slug}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Get Trip */
    get: operations['get_trip_api_v1_dive_trips__slug__get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/dive/people': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** List People */
    get: operations['list_people_api_v1_dive_people_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/dive/people/{slug}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get Person
     * @description A buddy's page. A visitor gets the name and the dives; the rest is for the owner.
     */
    get: operations['get_person_api_v1_dive_people__slug__get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/dive/gear': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Gear */
    get: operations['gear_api_v1_dive_gear_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/auth/magic-link': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Magic Link
     * @description Mail a sign-in link to the owner and say how many minutes it works.
     *
     *     The answer is the same for any address and does not wait for the mail, so it does not reveal
     *     the owner's. A mail that fails is in the server's log only.
     */
    post: operations['magic_link_api_v1_auth_magic_link_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/auth/verify': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Verify
     * @description Open the mailed link.
     *
     *     A browser opening it as a page (``Sec-Fetch-Mode: navigate`` with ``Sec-Fetch-Dest:
     *     document``) is signed in at once and sent to ``/admin``. Any other fetch (a mail
     *     scanner, a link preview, a prefetch) gets a small page whose button posts the token to
     *     ``POST /verify``, so fetching the link never spends it.
     */
    get: operations['verify_api_v1_auth_verify_get'];
    put?: never;
    /**
     * Verify Post
     * @description Redeem the mailed link's token from the sign-in page and send the browser on.
     */
    post: operations['verify_post_api_v1_auth_verify_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/auth/me': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Me */
    get: operations['me_api_v1_auth_me_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/auth/logout': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Logout */
    post: operations['logout_api_v1_auth_logout_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/auth/logout-everywhere': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Logout Everywhere
     * @description End every session of the owner, this one too, and every sign-in link that is out.
     */
    post: operations['logout_everywhere_api_v1_auth_logout_everywhere_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/meta/countries': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Meta Countries
     * @description Every country the log knows, by name, with its ISO alpha-3 and alpha-2 codes.
     */
    get: operations['meta_countries_api_v1_meta_countries_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/meta/licences': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Meta Licences
     * @description The licences a photo by someone else may carry here, with name and deed URL.
     */
    get: operations['meta_licences_api_v1_meta_licences_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/dives': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Admin List Dives
     * @description Every dive, newest first, as list rows; ``GET /dives/{number}`` has the full record.
     */
    get: operations['admin_list_dives_api_v1_admin_dives_get'];
    put?: never;
    /** Admin Create Dive */
    post: operations['admin_create_dive_api_v1_admin_dives_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/dives/next-number': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Admin Next Number */
    get: operations['admin_next_number_api_v1_admin_dives_next_number_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/dives/template': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Admin Dive Template
     * @description What the new-dive form starts from: previous dive, last dive at the site, recents.
     *
     *     ``date`` defaults to today; only dives on or before it count. ``before`` (a dive number)
     *     further limits the previous dive to dives logged before that one, so an existing dive
     *     (a draft under review) gets an earlier dive of its own day. An unknown ``site`` gives
     *     no ``at_site``.
     */
    get: operations['admin_dive_template_api_v1_admin_dives_template_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/dives/page': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Admin Dive Page
     * @description One page of the dive list, filtered by publish state, site and search words, and sorted.
     *
     *     ``q`` matches a dive number (``650`` or ``#650``), or the title, the site's names or a
     *     buddy's names; every word must match. ``site`` keeps the dives at that site id. Newest
     *     first unless ``sort``/``asc`` say otherwise.
     */
    get: operations['admin_dive_page_api_v1_admin_dives_page_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/dives/publish': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Admin Publish Dives
     * @description Make the listed drafts public in one commit; other dives are left as they are.
     */
    post: operations['admin_publish_dives_api_v1_admin_dives_publish_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/dives/{number}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Admin Get Dive */
    get: operations['admin_get_dive_api_v1_admin_dives__number__get'];
    /**
     * Admin Update Dive
     * @description Replace a dive with the form's fields, over the dive as stored at the moment of writing.
     *
     *     Attachments come from the stored dive, so a photo uploaded while the form was open stays.
     *     A ``cover_attachment_id`` that names none of the dive's attachments keeps the stored cover.
     *     ``buddy_notes`` None keeps the notes; a list keeps the notes it names, with their
     *     ``public``, and deletes the rest. Sign invites follow a new number; a buddy taken off the
     *     dive loses theirs.
     */
    put: operations['admin_update_dive_api_v1_admin_dives__number__put'];
    post?: never;
    /**
     * Admin Delete Dive
     * @description Delete a dive, its files no other record uses, and the invites to sign it.
     */
    delete: operations['admin_delete_dive_api_v1_admin_dives__number__delete'];
    options?: never;
    head?: never;
    /**
     * Admin Patch Dive
     * @description Change the fields that live outside the dive form, leaving everything else as stored.
     *
     *     Only the fields present in the body are written; ``cover_attachment_id`` must name one of
     *     the dive's attachments, or be ``null`` for no cover.
     */
    patch: operations['admin_patch_dive_api_v1_admin_dives__number__patch'];
    trace?: never;
  };
  '/api/v1/admin/dives/{number}/map-annotation': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /**
     * Admin Save Overlay
     * @description Save only the overlay of a dive; the rest of its file stays as it is, byte for byte.
     */
    put: operations['admin_save_overlay_api_v1_admin_dives__number__map_annotation_put'];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/dives/{number}/sign-requests': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Admin Request Signatures
     * @description Mail the dive's buddies a one-time link to sign it.
     *
     *     Without ``resend`` only buddies with an e-mail who were never asked for this dive and
     *     left no note are mailed (every buddy when ``people`` is null), so saving again mails
     *     only a newly added buddy. ``resend`` mails the named ``people`` a new link and kills the
     *     old one; a buddy who signed is never mailed again. A draft is refused with 422; a mail
     *     that cannot be sent gives 502 and leaves that buddy's invite as it was.
     */
    post: operations['admin_request_signatures_api_v1_admin_dives__number__sign_requests_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/dives/{number}/sign-requests/{person}/link': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Admin Take Sign Link
     * @description A new sign link for the buddy with slug ``person``, to pass on by hand; mails nobody.
     *
     *     It takes the place of an earlier link, which stops working. A draft is refused with 422,
     *     a buddy who signed already with 409.
     */
    post: operations['admin_take_sign_link_api_v1_admin_dives__number__sign_requests__person__link_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/dives/{number}/sign-requests/{person}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    /**
     * Admin Withdraw Sign Request
     * @description Withdraw the invite of the buddy with slug ``person``; its link stops working.
     */
    delete: operations['admin_withdraw_sign_request_api_v1_admin_dives__number__sign_requests__person__delete'];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/dives/{number}/buddy-notes/{person}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    /**
     * Admin Delete Buddy Note
     * @description Delete the note of the buddy with slug ``person``.
     */
    delete: operations['admin_delete_buddy_note_api_v1_admin_dives__number__buddy_notes__person__delete'];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/dives/{number}/attachments': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Admin Upload Attachment
     * @description Store a file and attach it to a dive; the first photo becomes the cover.
     *
     *     Photos are recognised by their bytes, whatever type was declared. Without ``public`` a
     *     photo is public unless it is a scan or a map; a file that is not a photo is private.
     */
    post: operations['admin_upload_attachment_api_v1_admin_dives__number__attachments_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/sites/{site_id}/attachments': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Admin Upload Site Attachment
     * @description Store a file and attach it to a site; without ``public`` a photo is public, a map is not.
     */
    post: operations['admin_upload_site_attachment_api_v1_admin_sites__site_id__attachments_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/sites/{site_id}/attachments/order': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /**
     * Admin Order Site Attachments
     * @description Put a site's attachments in the order of the ids given, in one commit.
     *
     *     Unknown ids are ignored; attachments left out keep their relative order after the listed
     *     ones.
     */
    put: operations['admin_order_site_attachments_api_v1_admin_sites__site_id__attachments_order_put'];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/people/{person_id}/avatar': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Admin Upload Avatar */
    post: operations['admin_upload_avatar_api_v1_admin_people__person_id__avatar_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/gear/items/{item_id}/photo': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Admin Upload Gear Photo */
    post: operations['admin_upload_gear_photo_api_v1_admin_gear_items__item_id__photo_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/dives/{number}/attachments/order': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /**
     * Admin Order Attachments
     * @description Put a dive's attachments in the order of the ids given, in one commit.
     *
     *     Unknown ids are ignored; attachments left out keep their relative order after the listed
     *     ones.
     */
    put: operations['admin_order_attachments_api_v1_admin_dives__number__attachments_order_put'];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/attachments/{media_id}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    /** Admin Delete Attachment */
    delete: operations['admin_delete_attachment_api_v1_admin_attachments__media_id__delete'];
    options?: never;
    head?: never;
    /**
     * Admin Patch Attachment
     * @description Change caption, credit, kind, order, visibility or the licence, author and source.
     */
    patch: operations['admin_patch_attachment_api_v1_admin_attachments__media_id__patch'];
    trace?: never;
  };
  '/api/v1/admin/sites': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Admin Sites */
    get: operations['admin_sites_api_v1_admin_sites_get'];
    put?: never;
    /**
     * Admin Create Site
     * @description Create a personal site.
     *
     *     The id must match ``{iso3}-{slug}`` (422 naming the pattern otherwise) and be free (409,
     *     saying whether the log or the commons has it). The country must be a known ISO 3166
     *     alpha-3 code (stored in capitals) and the id starts with it in lower case, or with
     *     ``xxx-`` when there is no country; the region must exist. Those 422s list the fields like
     *     a validation error. Existing sites keep whatever id they have, so the checks are on create
     *     only.
     */
    post: operations['admin_create_site_api_v1_admin_sites_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/sites/nearby': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Admin Sites Nearby
     * @description Sites that may already be the one being created: name or alias matches, or within reach.
     *
     *     Needs ``lat`` and ``lon`` together, ``name``, or both (422 otherwise).
     */
    get: operations['admin_sites_nearby_api_v1_admin_sites_nearby_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/sites/{site_id}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Admin Get Site */
    get: operations['admin_get_site_api_v1_admin_sites__site_id__get'];
    /**
     * Admin Update Site
     * @description Replace a site.
     *
     *     On a commons site only overlay material is accepted (422 otherwise); ``fork=true`` writes
     *     a personal copy that shadows the commons record instead. ``revision`` and ``changelog`` in
     *     the body are ignored and the stored ones kept, so a stale editor form cannot rewind a
     *     revision; the server moves to the next revision when an objective field changes, with
     *     ``note`` as the changelog entry when one is given.
     */
    put: operations['admin_update_site_api_v1_admin_sites__site_id__put'];
    post?: never;
    /**
     * Admin Delete Site
     * @description Delete a personal site, a fork (back to the commons) or the overlay of a commons site.
     */
    delete: operations['admin_delete_site_api_v1_admin_sites__site_id__delete'];
    options?: never;
    head?: never;
    /**
     * Admin Patch Site
     * @description Change the default map, prices or location visibility; the latter is objective.
     */
    patch: operations['admin_patch_site_api_v1_admin_sites__site_id__patch'];
    trace?: never;
  };
  '/api/v1/admin/sites/{site_id}/pin': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Admin Pin Site
     * @description Mark an overlay or fork as reviewed against the current commons revision.
     *
     *     404 for a personal site, a site without a commons record, or a commons site without an
     *     overlay: there is nothing pinned.
     */
    post: operations['admin_pin_site_api_v1_admin_sites__site_id__pin_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/sites/{site_id}/maps': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Admin Create Map */
    post: operations['admin_create_map_api_v1_admin_sites__site_id__maps_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/maps/{map_id}/copy': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Admin Copy Map
     * @description Make a personal copy of a commons map and show it first on its site.
     *
     *     The commons map stays as it is, and so do the routes that dives have on it. 409 when the
     *     map is already a personal one.
     */
    post: operations['admin_copy_map_api_v1_admin_maps__map_id__copy_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/sites/{site_id}/maps/seed': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Admin Seed Map
     * @description A starter site map from OpenStreetMap around the site; nothing is saved.
     *
     *     The radius defaults to one per site type. 404 when the site is unknown or has no
     *     coordinates, 503 when Overpass does not answer within its timeout.
     */
    post: operations['admin_seed_map_api_v1_admin_sites__site_id__maps_seed_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/maps/{map_id}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /**
     * Admin Update Map
     * @description Overwrite the drawing; an unchanged one is not saved again.
     *
     *     A station that is taken off the map leaves its id in ``retired_nodes``. Another station that
     *     comes with such an id gets a new one; the answer has it.
     */
    put: operations['admin_update_map_api_v1_admin_maps__map_id__put'];
    post?: never;
    /**
     * Admin Delete Map
     * @description Delete a map; 409 with the dives when some have an overlay on it.
     */
    delete: operations['admin_delete_map_api_v1_admin_maps__map_id__delete'];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/maps/{map_id}/changes': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Admin Preview Map
     * @description What saving this drawing does to the dives on the map; nothing is saved.
     *
     *     Each dive comes with its overlay on the map as it is now and on the drawing sent.
     */
    post: operations['admin_preview_map_api_v1_admin_maps__map_id__changes_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/maps/{map_id}/dives': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Admin Map Dives
     * @description The dives with an overlay on the map, and which of those need a look.
     */
    get: operations['admin_map_dives_api_v1_admin_maps__map_id__dives_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/maps/{map_id}/versions': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Admin Map Versions
     * @description The revisions of the map in the log's git history, newest first; none without git.
     */
    get: operations['admin_map_versions_api_v1_admin_maps__map_id__versions_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/maps/{map_id}/versions/{revision}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Admin Map Version
     * @description The map as it was at an earlier revision.
     */
    get: operations['admin_map_version_api_v1_admin_maps__map_id__versions__revision__get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/maps/{map_id}/versions/{revision}/restore': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Admin Restore Map
     * @description Bring an earlier drawing back, as a new revision; the dives follow as with any change.
     */
    post: operations['admin_restore_map_api_v1_admin_maps__map_id__versions__revision__restore_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/sites/{site_id}/maps/order': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /** Admin Order Maps */
    put: operations['admin_order_maps_api_v1_admin_sites__site_id__maps_order_put'];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/trips': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Admin Trips
     * @description Trips the owner sees on the site plus overrides that claim no dives, newest first.
     */
    get: operations['admin_trips_api_v1_admin_trips_get'];
    put?: never;
    /** Admin Create Trip */
    post: operations['admin_create_trip_api_v1_admin_trips_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/trips/{slug}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Admin Get Trip */
    get: operations['admin_get_trip_api_v1_admin_trips__slug__get'];
    /**
     * Admin Update Trip
     * @description Change an override's name, dates and description; ``merge`` and ``cover`` are kept.
     */
    put: operations['admin_update_trip_api_v1_admin_trips__slug__put'];
    post?: never;
    /**
     * Admin Delete Trip
     * @description Remove the override file; a derived trip it renamed or merged shows again.
     */
    delete: operations['admin_delete_trip_api_v1_admin_trips__slug__delete'];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/regions': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Admin Regions
     * @description Every region with its sites and dive count, and its description for the editor.
     */
    get: operations['admin_regions_api_v1_admin_regions_get'];
    put?: never;
    /** Admin Create Region */
    post: operations['admin_create_region_api_v1_admin_regions_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/regions/{region_id}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /** Admin Update Region */
    put: operations['admin_update_region_api_v1_admin_regions__region_id__put'];
    post?: never;
    /** Admin Delete Region */
    delete: operations['admin_delete_region_api_v1_admin_regions__region_id__delete'];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/people': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Admin People */
    get: operations['admin_people_api_v1_admin_people_get'];
    put?: never;
    /** Admin Create Person */
    post: operations['admin_create_person_api_v1_admin_people_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/people/{person_id}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Admin Get Person */
    get: operations['admin_get_person_api_v1_admin_people__person_id__get'];
    /**
     * Admin Update Person
     * @description Replace a person's fields; without ``bio_md`` the bio stays as it is.
     */
    put: operations['admin_update_person_api_v1_admin_people__person_id__put'];
    post?: never;
    /**
     * Admin Delete Person
     * @description Remove the person file and their media; refused while any dive still names them.
     */
    delete: operations['admin_delete_person_api_v1_admin_people__person_id__delete'];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/gear/items': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Admin Gear Items */
    get: operations['admin_gear_items_api_v1_admin_gear_items_get'];
    put?: never;
    /** Admin Create Gear Item */
    post: operations['admin_create_gear_item_api_v1_admin_gear_items_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/gear/items/{item_id}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /** Admin Update Gear Item */
    put: operations['admin_update_gear_item_api_v1_admin_gear_items__item_id__put'];
    post?: never;
    /** Admin Delete Gear Item */
    delete: operations['admin_delete_gear_item_api_v1_admin_gear_items__item_id__delete'];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/gear/setups': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Admin Gear Setups */
    get: operations['admin_gear_setups_api_v1_admin_gear_setups_get'];
    put?: never;
    /** Admin Create Gear Setup */
    post: operations['admin_create_gear_setup_api_v1_admin_gear_setups_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/gear/setups/{setup_id}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    /** Admin Update Gear Setup */
    put: operations['admin_update_gear_setup_api_v1_admin_gear_setups__setup_id__put'];
    post?: never;
    /** Admin Delete Gear Setup */
    delete: operations['admin_delete_gear_setup_api_v1_admin_gear_setups__setup_id__delete'];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/preview/markdown': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Admin Preview Markdown
     * @description Markdown rendered and sanitised exactly as the public pages show it.
     */
    post: operations['admin_preview_markdown_api_v1_admin_preview_markdown_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/meta/site-fields': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Admin Site Fields
     * @description Which site fields are objective (fork to edit), personal, additive or a preference.
     */
    get: operations['admin_site_fields_api_v1_admin_meta_site_fields_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/repo/status': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Admin Repo Status
     * @description State of the log repository, the commons checkout and the last load.
     */
    get: operations['admin_repo_status_api_v1_admin_repo_status_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/repo/push': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Admin Repo Push */
    post: operations['admin_repo_push_api_v1_admin_repo_push_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/repo/pull': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Admin Repo Pull
     * @description Pull the log and the commons, and read everything again, also files edited by hand.
     *
     *     What came in for the log is read before anyone can write again. When only the commons
     *     cannot be pulled the log is up to date all the same, and the answer is a 409.
     */
    post: operations['admin_repo_pull_api_v1_admin_repo_pull_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/repo/reload': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /** Admin Repo Reload */
    post: operations['admin_repo_reload_api_v1_admin_repo_reload_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/import/subsurface': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Admin Import Subsurface
     * @description Create draft dives (or attach profiles to matching ones) from a Subsurface export.
     *
     *     A dive is the logged one when number and moment agree. When only one of them does, the
     *     result lists both dives in ``matches`` and ``choices`` (``0:new,4:attach,5:skip``, by index)
     *     decides. By default a dive that shares only the number becomes a new draft and one that
     *     shares only the start is left out, so nothing is attached unasked.
     *
     *     A new site is public with its position, like any other; the file's notes about it are kept
     *     as owner-only notes.
     *
     *     With ``dry_run=true`` nothing is stored or written: the result says which dives would be
     *     created (with the numbers they would get) or updated, and which sites would be created.
     */
    post: operations['admin_import_subsurface_api_v1_admin_import_subsurface_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/import/shearwater': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Admin Import Shearwater
     * @description Attach Perdix profiles to the dives they belong to, or create drafts for new ones.
     *
     *     A dive matches when it already lists the computer's dive number, or starts within ten
     *     minutes of the computer's start time. Every file is kept as-is in storage. With
     *     ``dry_run=true`` nothing is stored or written; the result says what would happen.
     */
    post: operations['admin_import_shearwater_api_v1_admin_import_shearwater_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/import/shearwater-cloud': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Admin Import Shearwater Cloud
     * @description Import the dives of a Shearwater Cloud export as drafts, or attach their profiles.
     *
     *     The upload is the database the mobile app exports (Export (*.db)), the desktop
     *     ``dive_data.db``, or a ZIP holding either.
     *     Every dive in it is listed in ``dives`` with its status; by default the ``new`` and
     *     ``attach`` dives are imported, ``only`` (comma-separated computer dive numbers) limits that.
     *     ``clock_offset_min`` corrects the computer's clock before matching and writing, and the
     *     dives written with it carry a flag naming the correction. ``link`` (``673:675,672:680``)
     *     attaches ``new`` dives to the log dives the owner chose, and ``join`` (``13+14,37+38+39``)
     *     imports each group of computer dives as one dive. ``split`` (``614@1740,614@3970``) cuts a
     *     dive at the surface breaks starting at those seconds into parts, each its own log dive,
     *     with its own profile; ``link=614.2:612`` attaches a part. An attached profile fills the
     *     log dive's empty times, average depth and water temperature. Each imported dive's raw logs
     *     are kept in storage. With ``dry_run=true`` nothing is stored or written.
     */
    post: operations['admin_import_shearwater_cloud_api_v1_admin_import_shearwater_cloud_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/imports': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Admin Imports */
    get: operations['admin_imports_api_v1_admin_imports_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/commons/pull': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Admin Commons Pull
     * @description Fast-forward the commons checkout, pin ``divelog.yaml`` to it, list the stale sites.
     *
     *     409 when there is no commons, ``COMMONS_GIT_ENABLED`` is off, or git refuses the pull.
     */
    post: operations['admin_commons_pull_api_v1_admin_commons_pull_post'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/api/v1/admin/commons/sites': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Admin Commons Sites
     * @description Adopt-a-site search: commons sites by name, alias or area, or near a point.
     */
    get: operations['admin_commons_sites_api_v1_admin_commons_sites_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/health': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /** Health */
    get: operations['health_health_get'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
}
export type webhooks = Record<string, never>;
export interface components {
  schemas: {
    /** AccessPoint */
    'AccessPoint-Input': {
      /** Lat */
      lat?: number | null;
      /** Lon */
      lon?: number | null;
      /** Note */
      note?: string | null;
    } & {
      [key: string]: unknown;
    };
    /** AccessPoint */
    'AccessPoint-Output': {
      /** Lat */
      lat: number | null;
      /** Lon */
      lon: number | null;
      /** Note */
      note: string | null;
    } & {
      [key: string]: unknown;
    };
    /**
     * AdminDiveListItem
     * @description One row of the editor's dive list: what the table shows, filters and sorts on.
     *
     *     ``needs_look`` is there when the map changed and the dive's overlay needs a look.
     */
    AdminDiveListItem: {
      /** Number */
      number: number;
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Title */
      title: string;
      /** Site Name */
      site_name: string | null;
      /** Max Depth M */
      max_depth_m: number;
      /** Duration Min */
      duration_min: number;
      /** Tags */
      tags: string[];
      /** Attachments */
      attachments: number;
      /** Visibility */
      visibility: string;
      /** Needs Look */
      needs_look?: boolean | null;
    };
    /**
     * AdminDivePage
     * @description One page of the editor's dive list; ``total`` counts every row the filter matches.
     */
    AdminDivePage: {
      /** Items */
      items: components['schemas']['AdminDiveRow'][];
      /** Total */
      total: number;
      /** Offset */
      offset: number;
      /** Limit */
      limit: number;
    };
    /**
     * AdminDiveRow
     * @description A row of the paged dive list: the list row plus what its secondary links need.
     */
    AdminDiveRow: {
      /** Number */
      number: number;
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Title */
      title: string;
      /** Site Name */
      site_name: string | null;
      /** Max Depth M */
      max_depth_m: number;
      /** Duration Min */
      duration_min: number;
      /** Tags */
      tags: string[];
      /** Attachments */
      attachments: number;
      /** Visibility */
      visibility: string;
      /** Needs Look */
      needs_look?: boolean | null;
      /** Time In */
      time_in: string | null;
      /** Site Id */
      site_id: string | null;
      trip: components['schemas']['TripRef'] | null;
      signatures: components['schemas']['SignCount'] | null;
    };
    /** AttachmentOut */
    AttachmentOut: {
      /** Id */
      id: string;
      /** Kind */
      kind: string;
      /** Mime */
      mime: string;
      /** Bytes */
      bytes: number;
      /** Width */
      width: number | null;
      /** Height */
      height: number | null;
      /** Caption */
      caption: string;
      /**
       * Credit
       * @default
       */
      credit: string;
      /** Sort */
      sort: number;
      /**
       * Public
       * @default true
       */
      public: boolean;
      /** Taken At */
      taken_at: string | null;
      /** Original Name */
      original_name: string;
      /** Url */
      url: string;
      /** Variants */
      variants: {
        [key: string]: string;
      };
      /** Licence */
      licence: string | null;
      /** Author */
      author: string | null;
      /** Source */
      source: string | null;
    };
    /**
     * AttachmentPatch
     * @description The editable fields of an attachment; only those sent are written.
     *
     *     ``licence``, ``author`` and ``source`` credit someone else's photo: an empty string clears
     *     one, and ``licence`` must spell an allowlisted licence (``GET /meta/licences``).
     */
    AttachmentPatch: {
      /** Kind */
      kind?: ('photo' | 'scan' | 'map' | 'avatar' | 'video' | 'export') | null;
      /** Caption */
      caption?: string | null;
      /** Credit */
      credit?: string | null;
      /** Sort */
      sort?: number | null;
      /** Public */
      public?: boolean | null;
      /** Licence */
      licence?: string | null;
      /** Author */
      author?: string | null;
      /** Source */
      source?: string | null;
    };
    /**
     * Attribution
     * @description Licence and source of a site record taken from a shared commons.
     */
    Attribution: {
      /** Licence */
      licence: string;
      /** Source */
      source: string;
      /** Ref */
      ref: string | null;
    };
    /** Body_admin_import_shearwater_api_v1_admin_import_shearwater_post */
    Body_admin_import_shearwater_api_v1_admin_import_shearwater_post: {
      /** Files */
      files: string[];
    };
    /** Body_admin_import_shearwater_cloud_api_v1_admin_import_shearwater_cloud_post */
    Body_admin_import_shearwater_cloud_api_v1_admin_import_shearwater_cloud_post: {
      /**
       * File
       * Format: binary
       */
      file: string;
    };
    /** Body_admin_import_subsurface_api_v1_admin_import_subsurface_post */
    Body_admin_import_subsurface_api_v1_admin_import_subsurface_post: {
      /**
       * File
       * Format: binary
       */
      file: string;
    };
    /** Body_admin_upload_attachment_api_v1_admin_dives__number__attachments_post */
    Body_admin_upload_attachment_api_v1_admin_dives__number__attachments_post: {
      /**
       * File
       * Format: binary
       */
      file: string;
    };
    /** Body_admin_upload_avatar_api_v1_admin_people__person_id__avatar_post */
    Body_admin_upload_avatar_api_v1_admin_people__person_id__avatar_post: {
      /**
       * File
       * Format: binary
       */
      file: string;
    };
    /** Body_admin_upload_gear_photo_api_v1_admin_gear_items__item_id__photo_post */
    Body_admin_upload_gear_photo_api_v1_admin_gear_items__item_id__photo_post: {
      /**
       * File
       * Format: binary
       */
      file: string;
    };
    /** Body_admin_upload_site_attachment_api_v1_admin_sites__site_id__attachments_post */
    Body_admin_upload_site_attachment_api_v1_admin_sites__site_id__attachments_post: {
      /**
       * File
       * Format: binary
       */
      file: string;
    };
    /** Body_verify_post_api_v1_auth_verify_post */
    Body_verify_post_api_v1_auth_verify_post: {
      /** Token */
      token: string;
    };
    /**
     * BuddyNoteIn
     * @description The owner's say over an existing note: keep it (public or not); leaving it out deletes it.
     */
    BuddyNoteIn: {
      /** Person */
      person: string;
      /** Public */
      public: boolean;
    };
    /**
     * BuddyNoteOut
     * @description A buddy's note on a dive; ``person`` is the buddy's slug.
     */
    BuddyNoteOut: {
      /** Person */
      person: string;
      /** Comment */
      comment: string | null;
      /** Strokes */
      strokes: [number, number][][] | null;
      /**
       * Signed At
       * Format: date-time
       */
      signed_at: string;
      /** Public */
      public: boolean;
    };
    /**
     * BuddyOut
     * @description A buddy on a dive page, with what the two of us have logged together.
     */
    BuddyOut: {
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /** Avatar Url */
      avatar_url: string | null;
      /** Dives Together */
      dives_together: number;
      /** First Dive */
      first_dive: string | null;
      /** Last Dive */
      last_dive: string | null;
      /**
       * First Together
       * @default false
       */
      first_together: boolean;
    };
    /**
     * ChangeEntry
     * @description One line of a record's changelog: the revision it produced, when, by whom and why.
     */
    ChangeEntry: {
      /** Revision */
      revision: number;
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Author */
      author: string | null;
      /** Note */
      note: string;
    } & {
      [key: string]: unknown;
    };
    /**
     * CommonsPullOut
     * @description The result of a commons pull: heads before and after, the manifest pin, stale sites.
     */
    CommonsPullOut: {
      /** Previous Head */
      previous_head: string | null;
      /** Head */
      head: string | null;
      /**
       * Pinned
       * @default false
       */
      pinned: boolean;
      /** Stale */
      stale: components['schemas']['CommonsStaleSite'][];
    };
    /**
     * CommonsSiteHit
     * @description A commons site offered for adoption, with what this log already has of it.
     */
    CommonsSiteHit: {
      /** Id */
      id: string;
      /** Name */
      name: string;
      /** Country */
      country: string | null;
      /** Type */
      type: string;
      /** Lat */
      lat: number | null;
      /** Lon */
      lon: number | null;
      /** Area */
      area: string | null;
      /**
       * Dives
       * @default 0
       */
      dives: number;
      /**
       * Has Dives
       * @default false
       */
      has_dives: boolean;
      /**
       * Origin
       * @enum {string}
       */
      origin: 'log' | 'commons' | 'fork';
      /** Distance Km */
      distance_km: number | null;
    };
    /**
     * CommonsStaleSite
     * @description An overlay or fork the commons has moved past; ``new`` when this pull made it stale.
     */
    CommonsStaleSite: {
      /** Site Id */
      site_id: string;
      /**
       * Origin
       * @enum {string}
       */
      origin: 'log' | 'commons' | 'fork';
      /** Pinned Revision */
      pinned_revision: number | null;
      /** Current Revision */
      current_revision: number;
      /**
       * New
       * @default true
       */
      new: boolean;
    };
    /**
     * CountryOut
     * @description A country the log knows: ISO 3166 alpha-3 and alpha-2 codes and the English name.
     */
    CountryOut: {
      /** Iso3 */
      iso3: string;
      /** Iso2 */
      iso2: string;
      /** Name */
      name: string;
    };
    /** CountryStat */
    CountryStat: {
      /** Country Code */
      country_code: string;
      /** Country Name */
      country_name: string;
      /** Dives */
      dives: number;
    };
    /** DepthBucket */
    DepthBucket: {
      /** From M */
      from_m: number;
      /** To M */
      to_m: number;
      /** Dives */
      dives: number;
    };
    /**
     * DiveAdminOut
     * @description Admin view: raw identifiers alongside the public shape.
     */
    DiveAdminOut: {
      /** Number */
      number: number;
      /** Title */
      title: string;
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Time In */
      time_in: string | null;
      /** Time Out */
      time_out: string | null;
      /** Duration Min */
      duration_min: number;
      /** Max Depth M */
      max_depth_m: number;
      /** Avg Depth M */
      avg_depth_m: number | null;
      /** Water Temp C */
      water_temp_c: number | null;
      /** Surface Temp C */
      surface_temp_c: number | null;
      /** Air Temp C */
      air_temp_c: number | null;
      /** Thermocline M */
      thermocline_m: number | null;
      /** Visibility M */
      visibility_m: number | null;
      /** Visibility Raw */
      visibility_raw: string | null;
      site: components['schemas']['SiteOut'] | null;
      /** Section */
      section: string | null;
      trip: components['schemas']['TripOut'] | null;
      /** Tags */
      tags: string[];
      /** Types Raw */
      types_raw: string | null;
      /** Gas */
      gas: string | null;
      /** O2 Pct */
      o2_pct: number | null;
      /** O2 Measured Pct */
      o2_measured_pct: number | null;
      /** He Pct */
      he_pct: number | null;
      /** Gas Raw */
      gas_raw: string | null;
      /** Mode */
      mode: string;
      /** Suit */
      suit: string | null;
      /** Weights Kg */
      weights_kg: number | null;
      /** Cylinder */
      cylinder: string | null;
      /** Pressure In Bar */
      pressure_in_bar: number | null;
      /** Pressure Out Bar */
      pressure_out_bar: number | null;
      /** Tanks */
      tanks: components['schemas']['TankOut'][];
      /** Sac L Min */
      sac_l_min: number | null;
      /** Sac Basis */
      sac_basis: string | null;
      /** Safety Stop Min */
      safety_stop_min: number | null;
      /** Surface Interval */
      surface_interval: string | null;
      /** Conditions */
      conditions: string | null;
      /** Difficulty */
      difficulty: string | null;
      /** Course */
      course: string | null;
      /** Rating */
      rating: number | null;
      gear_setup: components['schemas']['GearSetupRef'] | null;
      /** Guide */
      guide: string | null;
      /** Body Md */
      body_md: string;
      /** Notes Nl */
      notes_nl: string | null;
      /** Visibility */
      visibility: string;
      /** Buddies */
      buddies: components['schemas']['BuddyOut'][];
      /** Attachments */
      attachments: components['schemas']['AttachmentOut'][];
      /** Cover Attachment Id */
      cover_attachment_id: string | null;
      /** Computer */
      computer: number[];
      /** Profile */
      profile: components['schemas']['ProfileSample-Output'][] | null;
      profile_meta: components['schemas']['ProfileMeta'] | null;
      map_annotation: components['schemas']['DiveMapAnnotation-Output'] | null;
      /**
       * Annotation Stale
       * @default false
       */
      annotation_stale: boolean;
      /**
       * Annotation Dropped Legs
       * @default 0
       */
      annotation_dropped_legs: number;
      map: components['schemas']['SiteMapOut'] | null;
      overlay?: components['schemas']['OverlayHelp'] | null;
      /** Prev Number */
      prev_number: number | null;
      /** Next Number */
      next_number: number | null;
      /** Prev Site Name */
      prev_site_name: string | null;
      /** Next Site Name */
      next_site_name: string | null;
      /** Site Dive Index */
      site_dive_index: number | null;
      /** Day Index */
      day_index: number | null;
      /** Same Day */
      same_day: components['schemas']['SameDayDive'][];
      /** Context Facts */
      context_facts: string[];
      /** Buddy Notes */
      buddy_notes: components['schemas']['BuddyNoteOut'][];
      private: components['schemas']['DivePrivate'] | null;
      /** Id */
      id: number;
      /** People Ids */
      people_ids: string[];
      /** Site Id */
      site_id: string | null;
      /** Trip Id */
      trip_id: string | null;
      /** Gear Setup Id */
      gear_setup_id: string | null;
      /** Country */
      country: string | null;
      /** Sign Requests */
      sign_requests: components['schemas']['SignRequestOut'][];
      /**
       * Body Html
       * @description The dive story as sanitised HTML.
       */
      readonly body_html: string;
    };
    /**
     * DiveEnvelope
     * @description Shape used by the public index endpoint.
     */
    DiveEnvelope: {
      /** Dives */
      dives: components['schemas']['DiveListItem'][];
      /** Total */
      total: number;
      /** Tags */
      tags: string[];
      /** Countries */
      countries: components['schemas']['CountryStat'][];
      /** Years */
      years: number[];
      /** Regions */
      regions: string[];
      /** Site Types */
      site_types: string[];
      /** Gear Setups */
      gear_setups: components['schemas']['GearSetupRef'][];
    };
    /** DiveIn */
    DiveIn: {
      /** Number */
      number: number;
      /**
       * Title
       * @default
       */
      title?: string;
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Time In */
      time_in?: string | null;
      /** Time Out */
      time_out?: string | null;
      /** Duration Min */
      duration_min: number;
      /** Max Depth M */
      max_depth_m: number;
      /** Avg Depth M */
      avg_depth_m?: number | null;
      /** Water Temp C */
      water_temp_c?: number | null;
      /** Surface Temp C */
      surface_temp_c?: number | null;
      /** Air Temp C */
      air_temp_c?: number | null;
      /** Thermocline M */
      thermocline_m?: number | null;
      /** Visibility M */
      visibility_m?: number | null;
      /** Visibility Raw */
      visibility_raw?: string | null;
      /** Site Id */
      site_id?: string | null;
      /** Section */
      section?: string | null;
      /** Trip Id */
      trip_id?: string | null;
      /** Tags */
      tags?: string[];
      /** Types Raw */
      types_raw?: string | null;
      /** Gas */
      gas?: ('air' | 'nitrox' | 'trimix') | null;
      /** O2 Pct */
      o2_pct?: number | null;
      /** O2 Measured Pct */
      o2_measured_pct?: number | null;
      /** He Pct */
      he_pct?: number | null;
      /** Gas Raw */
      gas_raw?: string | null;
      /**
       * Mode
       * @default OC
       * @enum {string}
       */
      mode?: 'OC' | 'CCR' | 'sidemount';
      /** Suit */
      suit?: string | null;
      /** Weights Kg */
      weights_kg?: number | null;
      /** Cylinder */
      cylinder?: string | null;
      /** Pressure In Bar */
      pressure_in_bar?: number | null;
      /** Pressure Out Bar */
      pressure_out_bar?: number | null;
      /** Tanks */
      tanks?: components['schemas']['TankIn'][];
      /** Safety Stop Min */
      safety_stop_min?: number | null;
      /** Surface Interval */
      surface_interval?: string | null;
      /** Conditions */
      conditions?: string | null;
      /** Difficulty */
      difficulty?: string | null;
      /** Course */
      course?: string | null;
      /** Rating */
      rating?: number | null;
      /** Gear Setup Id */
      gear_setup_id?: string | null;
      /** Guide */
      guide?: string | null;
      /** Operator */
      operator?: string | null;
      /** Buddy Raw */
      buddy_raw?: string | null;
      /** Buddy Role */
      buddy_role?: string | null;
      /**
       * Body Md
       * @default
       */
      body_md?: string;
      /** Notes Nl */
      notes_nl?: string | null;
      /**
       * Visibility
       * @default public
       * @enum {string}
       */
      visibility?: 'public' | 'private' | 'draft';
      /** People Ids */
      people_ids?: string[];
      /** Cover Attachment Id */
      cover_attachment_id?: string | null;
      /** Computer */
      computer?: number[];
      /** Flags */
      flags?: string[];
      /** Sketch */
      sketch?: string | null;
      /** Profile */
      profile?: components['schemas']['ProfileSample-Input'][] | null;
      map_annotation?: components['schemas']['DiveMapAnnotation-Input'] | null;
      /** Buddy Notes */
      buddy_notes?: components['schemas']['BuddyNoteIn'][] | null;
    };
    /**
     * DiveListItem
     * @description Compact row for the searchable index; a few hundred of these are one request.
     */
    DiveListItem: {
      /** Number */
      number: number;
      /** Title */
      title: string;
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Time In */
      time_in: string | null;
      /** Duration Min */
      duration_min: number;
      /** Max Depth M */
      max_depth_m: number;
      /** Water Temp C */
      water_temp_c: number | null;
      /** Tags */
      tags: string[];
      /** Gas */
      gas: string | null;
      /** Gases */
      gases: string[];
      /** Mode */
      mode: string;
      site: components['schemas']['SiteSummary'] | null;
      /** Section */
      section: string | null;
      /** Buddies */
      buddies: components['schemas']['PersonPublic'][];
      /** Gear Setup */
      gear_setup: string | null;
      /** Rating */
      rating: number | null;
      /** Has Photos */
      has_photos: boolean;
      /** Has Profile */
      has_profile: boolean;
      /** Spark */
      spark: number[] | null;
      /** Cover Url */
      cover_url: string | null;
      /** Search Text */
      search_text: string;
      trip: components['schemas']['TripRef'] | null;
    };
    /**
     * DiveMapAnnotation
     * @description What one dive did on a site map.
     *
     *     ``route`` follows the drawn line of a stick map, leg by leg in swim order; ``path`` is a
     *     free-drawn track on a site map. ``turn`` names the station, ``turn_at`` the path point,
     *     where the dive turned.
     *
     *     With ``parts`` those hold the truth, and ``route``, ``turn``, ``path`` and ``turn_at`` are
     *     the nearest an older version of the log can show. ``locator`` is where (0, 0) sits for an
     *     overlay with ``map_id`` ``locator``, drawn on the locator map of a site; a visitor gets none
     *     for a site whose position is not shown.
     */
    'DiveMapAnnotation-Input': {
      /** Map Id */
      map_id: string;
      /**
       * Revision
       * @default 1
       */
      revision?: number;
      /** Route */
      route?: components['schemas']['MapEdgeRef'][];
      /** Turn */
      turn?: string | null;
      /** Pins */
      pins?: components['schemas']['DiveMapPin-Input'][];
      /** Path */
      path?: components['schemas']['MapPoint'][];
      /** Turn At */
      turn_at?: number | null;
      /**
       * Note
       * @default
       */
      note?: string;
      /** Parts */
      parts?: components['schemas']['OverlayPart'][] | null;
      turned?: components['schemas']['OverlayTurn'] | null;
      locator?: components['schemas']['MapOrigin'] | null;
    };
    /**
     * DiveMapAnnotation
     * @description What one dive did on a site map.
     *
     *     ``route`` follows the drawn line of a stick map, leg by leg in swim order; ``path`` is a
     *     free-drawn track on a site map. ``turn`` names the station, ``turn_at`` the path point,
     *     where the dive turned.
     *
     *     With ``parts`` those hold the truth, and ``route``, ``turn``, ``path`` and ``turn_at`` are
     *     the nearest an older version of the log can show. ``locator`` is where (0, 0) sits for an
     *     overlay with ``map_id`` ``locator``, drawn on the locator map of a site; a visitor gets none
     *     for a site whose position is not shown.
     */
    'DiveMapAnnotation-Output': {
      /** Map Id */
      map_id: string;
      /**
       * Revision
       * @default 1
       */
      revision: number;
      /** Route */
      route: components['schemas']['MapEdgeRef'][];
      /** Turn */
      turn: string | null;
      /** Pins */
      pins: components['schemas']['DiveMapPin-Output'][];
      /** Path */
      path: components['schemas']['MapPoint'][];
      /** Turn At */
      turn_at: number | null;
      /**
       * Note
       * @default
       */
      note: string;
      /** Parts */
      parts?: components['schemas']['OverlayPart'][] | null;
      turned?: components['schemas']['OverlayTurn'] | null;
      locator?: components['schemas']['MapOrigin'] | null;
    };
    /**
     * DiveMapPin
     * @description A note or mark at a spot; without ``kind`` it is a note.
     *
     *     A ``kind`` this version does not know is kept and shown as a note.
     */
    'DiveMapPin-Input': {
      /** Node */
      node?: string | null;
      edge?: components['schemas']['OverlayEdgeAnchor'] | null;
      /** On */
      on?: string[] | null;
      /** Id */
      id: string;
      /** X */
      x: number;
      /** Y */
      y: number;
      /**
       * Note
       * @default
       */
      note?: string;
      /** Kind */
      kind?: string | null;
      /** Depth */
      depth?: number | null;
      /** Minute */
      minute?: number | null;
      /** Ref */
      ref?: string | null;
    };
    /**
     * DiveMapPin
     * @description A note or mark at a spot; without ``kind`` it is a note.
     *
     *     A ``kind`` this version does not know is kept and shown as a note.
     */
    'DiveMapPin-Output': {
      /** Node */
      node?: string | null;
      edge?: components['schemas']['OverlayEdgeAnchor'] | null;
      /** On */
      on?: string[] | null;
      /** Id */
      id: string;
      /** X */
      x: number;
      /** Y */
      y: number;
      /**
       * Note
       * @default
       */
      note: string;
      /** Kind */
      kind?: string | null;
      /** Depth */
      depth?: number | null;
      /** Minute */
      minute?: number | null;
      /** Ref */
      ref?: string | null;
    };
    /**
     * DiveOut
     * @description A dive as its page shows it.
     *
     *     ``overlay`` says how ``map_annotation`` stands on its map. When the map was drawn anew since,
     *     ``map`` is the old one, which the overlay belongs on.
     */
    DiveOut: {
      /** Number */
      number: number;
      /** Title */
      title: string;
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Time In */
      time_in: string | null;
      /** Time Out */
      time_out: string | null;
      /** Duration Min */
      duration_min: number;
      /** Max Depth M */
      max_depth_m: number;
      /** Avg Depth M */
      avg_depth_m: number | null;
      /** Water Temp C */
      water_temp_c: number | null;
      /** Surface Temp C */
      surface_temp_c: number | null;
      /** Air Temp C */
      air_temp_c: number | null;
      /** Thermocline M */
      thermocline_m: number | null;
      /** Visibility M */
      visibility_m: number | null;
      /** Visibility Raw */
      visibility_raw: string | null;
      site: components['schemas']['SiteOut'] | null;
      /** Section */
      section: string | null;
      trip: components['schemas']['TripOut'] | null;
      /** Tags */
      tags: string[];
      /** Types Raw */
      types_raw: string | null;
      /** Gas */
      gas: string | null;
      /** O2 Pct */
      o2_pct: number | null;
      /** O2 Measured Pct */
      o2_measured_pct: number | null;
      /** He Pct */
      he_pct: number | null;
      /** Gas Raw */
      gas_raw: string | null;
      /** Mode */
      mode: string;
      /** Suit */
      suit: string | null;
      /** Weights Kg */
      weights_kg: number | null;
      /** Cylinder */
      cylinder: string | null;
      /** Pressure In Bar */
      pressure_in_bar: number | null;
      /** Pressure Out Bar */
      pressure_out_bar: number | null;
      /** Tanks */
      tanks: components['schemas']['TankOut'][];
      /** Sac L Min */
      sac_l_min: number | null;
      /** Sac Basis */
      sac_basis: string | null;
      /** Safety Stop Min */
      safety_stop_min: number | null;
      /** Surface Interval */
      surface_interval: string | null;
      /** Conditions */
      conditions: string | null;
      /** Difficulty */
      difficulty: string | null;
      /** Course */
      course: string | null;
      /** Rating */
      rating: number | null;
      gear_setup: components['schemas']['GearSetupRef'] | null;
      /** Guide */
      guide: string | null;
      /** Body Md */
      body_md: string;
      /** Notes Nl */
      notes_nl: string | null;
      /** Visibility */
      visibility: string;
      /** Buddies */
      buddies: components['schemas']['BuddyOut'][];
      /** Attachments */
      attachments: components['schemas']['AttachmentOut'][];
      /** Cover Attachment Id */
      cover_attachment_id: string | null;
      /** Computer */
      computer: number[];
      /** Profile */
      profile: components['schemas']['ProfileSample-Output'][] | null;
      profile_meta: components['schemas']['ProfileMeta'] | null;
      map_annotation: components['schemas']['DiveMapAnnotation-Output'] | null;
      /**
       * Annotation Stale
       * @default false
       */
      annotation_stale: boolean;
      /**
       * Annotation Dropped Legs
       * @default 0
       */
      annotation_dropped_legs: number;
      map: components['schemas']['SiteMapOut'] | null;
      overlay?: components['schemas']['OverlayHelp'] | null;
      /** Prev Number */
      prev_number: number | null;
      /** Next Number */
      next_number: number | null;
      /** Prev Site Name */
      prev_site_name: string | null;
      /** Next Site Name */
      next_site_name: string | null;
      /** Site Dive Index */
      site_dive_index: number | null;
      /** Day Index */
      day_index: number | null;
      /** Same Day */
      same_day: components['schemas']['SameDayDive'][];
      /** Context Facts */
      context_facts: string[];
      /** Buddy Notes */
      buddy_notes: components['schemas']['BuddyNoteOut'][];
      private: components['schemas']['DivePrivate'] | null;
      /**
       * Body Html
       * @description The dive story as sanitised HTML.
       */
      readonly body_html: string;
    };
    /**
     * DiveOverlayIn
     * @description The overlay of a dive on its own; None takes it away.
     */
    DiveOverlayIn: {
      map_annotation: components['schemas']['DiveMapAnnotation-Input'] | null;
    };
    /**
     * DivePatch
     * @description The fields that change on their own, outside the dive form: for now the cover.
     */
    DivePatch: {
      /** Cover Attachment Id */
      cover_attachment_id?: string | null;
    };
    /** DivePrivate */
    DivePrivate: {
      /** People */
      people: components['schemas']['PersonPrivate'][];
      /** Buddy Raw */
      buddy_raw: string | null;
      /** Buddy Role */
      buddy_role: string | null;
      /** Operator */
      operator: string | null;
      /** Flags */
      flags: string[];
      /** Sketch */
      sketch: string | null;
      /** Site Name Raw */
      site_name_raw: string | null;
      /** Area Raw */
      area_raw: string | null;
    };
    /** DiveStats */
    DiveStats: {
      /** Total Dives */
      total_dives: number;
      /** Private Dives */
      private_dives: number;
      /** Total Minutes */
      total_minutes: number;
      /** Max Depth M */
      max_depth_m: number;
      /** Avg Depth M */
      avg_depth_m: number | null;
      /** Avg Duration Min */
      avg_duration_min: number | null;
      /** Countries */
      countries: number;
      /** Sites */
      sites: number;
      /** First Dive */
      first_dive: string | null;
      /** Last Dive */
      last_dive: string | null;
      /** Tags */
      tags: components['schemas']['TagStat'][];
      /** Deep Dives */
      deep_dives: number;
      /** Years */
      years: components['schemas']['YearStat'][];
      /** Country Breakdown */
      country_breakdown: components['schemas']['CountryStat'][];
      /** Depth Buckets */
      depth_buckets: components['schemas']['DepthBucket'][];
      /** Map Sites */
      map_sites: components['schemas']['MapSite'][];
      deepest: components['schemas']['RecordDive'] | null;
      longest: components['schemas']['RecordDive'] | null;
      coldest: components['schemas']['RecordDive'] | null;
    };
    /**
     * DiveSummary
     * @description Tiny payload for the front-page tile.
     */
    DiveSummary: {
      /** Total Dives */
      total_dives: number;
      /** Total Hours */
      total_hours: number;
      /** Countries */
      countries: number;
      /** Max Depth M */
      max_depth_m: number;
      /** Last Dive */
      last_dive: string | null;
      /** Last Dive Site */
      last_dive_site: string | null;
      /** Cave Dives */
      cave_dives: number;
      /** Scooter Dives */
      scooter_dives: number;
    };
    /**
     * DiveTemplateDive
     * @description A stored dive as the form's input; the same fields as ``DiveIn``, sent back out.
     */
    DiveTemplateDive: {
      /** Number */
      number: number;
      /**
       * Title
       * @default
       */
      title: string;
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Time In */
      time_in: string | null;
      /** Time Out */
      time_out: string | null;
      /** Duration Min */
      duration_min: number;
      /** Max Depth M */
      max_depth_m: number;
      /** Avg Depth M */
      avg_depth_m: number | null;
      /** Water Temp C */
      water_temp_c: number | null;
      /** Surface Temp C */
      surface_temp_c: number | null;
      /** Air Temp C */
      air_temp_c: number | null;
      /** Thermocline M */
      thermocline_m: number | null;
      /** Visibility M */
      visibility_m: number | null;
      /** Visibility Raw */
      visibility_raw: string | null;
      /** Site Id */
      site_id: string | null;
      /** Section */
      section: string | null;
      /** Trip Id */
      trip_id: string | null;
      /** Tags */
      tags: string[];
      /** Types Raw */
      types_raw: string | null;
      /** Gas */
      gas: ('air' | 'nitrox' | 'trimix') | null;
      /** O2 Pct */
      o2_pct: number | null;
      /** O2 Measured Pct */
      o2_measured_pct: number | null;
      /** He Pct */
      he_pct: number | null;
      /** Gas Raw */
      gas_raw: string | null;
      /**
       * Mode
       * @default OC
       * @enum {string}
       */
      mode: 'OC' | 'CCR' | 'sidemount';
      /** Suit */
      suit: string | null;
      /** Weights Kg */
      weights_kg: number | null;
      /** Cylinder */
      cylinder: string | null;
      /** Pressure In Bar */
      pressure_in_bar: number | null;
      /** Pressure Out Bar */
      pressure_out_bar: number | null;
      /** Tanks */
      tanks: components['schemas']['TankOut'][];
      /** Safety Stop Min */
      safety_stop_min: number | null;
      /** Surface Interval */
      surface_interval: string | null;
      /** Conditions */
      conditions: string | null;
      /** Difficulty */
      difficulty: string | null;
      /** Course */
      course: string | null;
      /** Rating */
      rating: number | null;
      /** Gear Setup Id */
      gear_setup_id: string | null;
      /** Guide */
      guide: string | null;
      /** Operator */
      operator: string | null;
      /** Buddy Raw */
      buddy_raw: string | null;
      /** Buddy Role */
      buddy_role: string | null;
      /**
       * Body Md
       * @default
       */
      body_md: string;
      /** Notes Nl */
      notes_nl: string | null;
      /**
       * Visibility
       * @default public
       * @enum {string}
       */
      visibility: 'public' | 'private' | 'draft';
      /** People Ids */
      people_ids: string[];
      /** Cover Attachment Id */
      cover_attachment_id: string | null;
      /** Computer */
      computer: number[];
      /** Flags */
      flags: string[];
      /** Sketch */
      sketch: string | null;
      /** Profile */
      profile: components['schemas']['ProfileSample-Output'][] | null;
      map_annotation: components['schemas']['DiveMapAnnotation-Output'] | null;
      /** Buddy Notes */
      buddy_notes: components['schemas']['BuddyNoteIn'][] | null;
    };
    /**
     * DiveTemplateOut
     * @description Everything the new-dive form starts from, in one request.
     *
     *     ``previous`` is the latest dive on or before ``date`` as the form's input (its profile
     *     left out), ``at_site`` the latest dive at the requested site, ``recent_sites`` up to 8
     *     sites by last dive, ``frequent_people`` up to 12 people by dives together in the 24 months
     *     before ``date`` (then by name), ``trip_for_date`` the trip whose dates hold ``date``.
     */
    DiveTemplateOut: {
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Next Number */
      next_number: number;
      previous: components['schemas']['DiveTemplateDive'] | null;
      at_site: components['schemas']['SiteLastDive'] | null;
      /** Recent Sites */
      recent_sites: components['schemas']['TemplateSite'][];
      /** Frequent People */
      frequent_people: components['schemas']['TemplatePerson'][];
      trip_for_date: components['schemas']['TripOut'] | null;
    };
    /**
     * DiveTimeline
     * @description Front-page timeline: dives per year, gaps included, and the latest public dive.
     */
    DiveTimeline: {
      /** Years */
      years: components['schemas']['TimelineYear'][];
      latest: components['schemas']['TimelineDive'] | null;
    };
    /**
     * DivesPublishIn
     * @description The dives to publish; numbers that are not drafts are left as they are.
     */
    DivesPublishIn: {
      /** Numbers */
      numbers: number[];
    };
    /**
     * DivesPublishOut
     * @description ``published`` were drafts and are public now; ``unchanged`` were not drafts or unknown.
     */
    DivesPublishOut: {
      /** Published */
      published: number[];
      /** Unchanged */
      unchanged: number[];
    };
    /** GearItemIn */
    GearItemIn: {
      /** Name */
      name: string;
      /**
       * Category
       * @enum {string}
       */
      category:
        | 'regulator'
        | 'bcd'
        | 'wing'
        | 'computer'
        | 'dpv'
        | 'light'
        | 'suit'
        | 'cylinder'
        | 'mask'
        | 'fins'
        | 'reel'
        | 'camera'
        | 'other';
      /**
       * Brand
       * @default
       */
      brand?: string;
      /**
       * Model
       * @default
       */
      model?: string;
      /** Acquired */
      acquired?: string | null;
      /** Retired */
      retired?: string | null;
      /**
       * Notes Md
       * @default
       */
      notes_md?: string;
      /**
       * Sort
       * @default 0
       */
      sort?: number;
    };
    /** GearItemOut */
    GearItemOut: {
      /** Id */
      id: string;
      /** Name */
      name: string;
      /** Category */
      category: string;
      /** Brand */
      brand: string;
      /** Model */
      model: string;
      /** Acquired */
      acquired: string | null;
      /** Retired */
      retired: string | null;
      /** Notes Md */
      notes_md: string;
      /** Sort */
      sort: number;
      /** Photo Url */
      photo_url: string | null;
      /**
       * Dive Count
       * @default 0
       */
      dive_count: number;
      /**
       * Notes Html
       * @description The notes as sanitised HTML.
       */
      readonly notes_html: string;
    };
    /** GearPage */
    GearPage: {
      /** Setups */
      setups: components['schemas']['GearSetupOut'][];
      /** Items */
      items: components['schemas']['GearItemOut'][];
    };
    /** GearSetupIn */
    GearSetupIn: {
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /**
       * Description Md
       * @default
       */
      description_md?: string;
      /**
       * Sort
       * @default 0
       */
      sort?: number;
      /** Item Ids */
      item_ids?: string[];
      /** Tanks */
      tanks?: components['schemas']['TankIn'][];
      /** Suit */
      suit?: string | null;
      /** Weights Kg */
      weights_kg?: number | null;
    };
    /** GearSetupOut */
    GearSetupOut: {
      /** Id */
      id: string;
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /** Description Md */
      description_md: string;
      /** Sort */
      sort: number;
      /** Items */
      items: components['schemas']['GearItemOut'][];
      /**
       * Dive Count
       * @default 0
       */
      dive_count: number;
      /** Tanks */
      tanks: components['schemas']['TankOut'][];
      /** Suit */
      suit: string | null;
      /** Weights Kg */
      weights_kg: number | null;
      /**
       * Description Html
       * @description The description as sanitised HTML.
       */
      readonly description_html: string;
    };
    /** GearSetupRef */
    GearSetupRef: {
      /** Slug */
      slug: string;
      /** Name */
      name: string;
    };
    /** HTTPValidationError */
    HTTPValidationError: {
      /** Detail */
      detail?: components['schemas']['ValidationError'][];
    };
    /**
     * ImportBreakOut
     * @description A surface interval inside a computer dive, where the owner may split it.
     *
     *     ``start_s`` and ``end_s`` are the seconds of its first and last surface sample; ``start_s``
     *     names the break in ``split``. ``start`` and ``end`` are the corrected wall-clock times as
     *     ``HH:MM``. ``suggested`` is true when a log dive without this computer's profile starts in
     *     or just after the break.
     */
    ImportBreakOut: {
      /** Start S */
      start_s: number;
      /** End S */
      end_s: number;
      /** Minutes */
      minutes: number;
      /** Start */
      start: string;
      /** End */
      end: string;
      /**
       * Suggested
       * @default false
       */
      suggested: boolean;
    };
    /**
     * ImportCandidateOut
     * @description A log dive a new computer dive may belong to: same date, no profile from this computer.
     *
     *     ``site`` is the site's name, else the name as logged. ``minutes_apart`` is the distance
     *     between the dive's ``time_in`` and the corrected computer start in whole minutes, null
     *     without a ``time_in``.
     */
    ImportCandidateOut: {
      /** Number */
      number: number;
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Time In */
      time_in: string | null;
      /** Site */
      site: string | null;
      /** Max Depth M */
      max_depth_m: number;
      /** Minutes Apart */
      minutes_apart: number | null;
    };
    /**
     * ImportDiveOut
     * @description One dive of a dive computer export and how it relates to the log.
     *
     *     ``start`` is the local start after the clock offset, ``computer_start`` as the computer
     *     logged it, both ISO 8601 without a zone. ``status`` is ``new`` (not in the log),
     *     ``attach`` (a log dive without this profile), ``have`` (already imported) or ``error``
     *     (the log could not be read; ``error`` says why). ``dive_number`` is the log dive it
     *     matches, or the number a new dive gets (on a dry run) or got.
     *     ``selected`` is whether a preview ticks the row by default. A ``new`` row lists the
     *     same-day log dives it may belong to in ``candidates`` and the one to pre-select in
     *     ``suggested``. ``surface_before_min`` is the time since the previous dive of the same
     *     computer that day ended. ``joined_to`` names the first dive of the join a row is part of.
     *     ``breaks`` lists the dive's surface intervals (none for an error or a joined row) and
     *     ``parts`` the parts of a dive the request split; the row's status then describes part 1.
     */
    ImportDiveOut: {
      /** Computer No */
      computer_no: number;
      /** Serial */
      serial: string;
      /** Model */
      model: string | null;
      /** Start */
      start: string;
      /** Computer Start */
      computer_start: string;
      /** Max Depth M */
      max_depth_m: number;
      /** Duration Min */
      duration_min: number;
      /**
       * Status
       * @enum {string}
       */
      status: 'new' | 'attach' | 'have' | 'error';
      /** Dive Number */
      dive_number: number | null;
      /** Error */
      error: string | null;
      /**
       * Selected
       * @default false
       */
      selected: boolean;
      /** Candidates */
      candidates: components['schemas']['ImportCandidateOut'][];
      /** Suggested */
      suggested: number | null;
      /** Surface Before Min */
      surface_before_min: number | null;
      /** Joined To */
      joined_to: number | null;
      /** Breaks */
      breaks: components['schemas']['ImportBreakOut'][];
      /** Parts */
      parts: components['schemas']['ImportPartOut'][];
    };
    /**
     * ImportMatchDive
     * @description One side of a possible match; ``time_in`` is ``HH:MM``.
     */
    ImportMatchDive: {
      /** Number */
      number: number | null;
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Time In */
      time_in: string | null;
      /** Duration Min */
      duration_min: number | null;
      /** Max Depth M */
      max_depth_m: number | null;
      /** Site */
      site: string | null;
    };
    /**
     * ImportMatchOut
     * @description A dive in the file that may be a logged one, for the owner to decide.
     *
     *     ``index`` names the dive in the ``choices`` of the request. ``agrees`` says what the two
     *     share: only the number, or only the start. ``choice`` is what this run did with it, and
     *     ``can_attach`` is false when the file has no profile or the logged dive already has one.
     */
    ImportMatchOut: {
      /** Index */
      index: number;
      /**
       * Agrees
       * @enum {string}
       */
      agrees: 'number' | 'start';
      in_file: components['schemas']['ImportMatchDive'];
      logged: components['schemas']['ImportMatchDive'];
      /** Can Attach */
      can_attach: boolean;
      /**
       * Choice
       * @enum {string}
       */
      choice: 'new' | 'attach' | 'skip';
    };
    /**
     * ImportPartOut
     * @description One part of a computer dive the request split, and the log dive it becomes.
     *
     *     ``part`` counts from 1; ``start`` is the corrected local start. ``dive_number`` is the
     *     attach target, or the number a new dive gets (on a dry run) or got. A ``new`` part lists
     *     its ``candidates`` and ``suggested`` as a row does.
     */
    ImportPartOut: {
      /** Part */
      part: number;
      /** Start */
      start: string;
      /** Duration Min */
      duration_min: number;
      /** Max Depth M */
      max_depth_m: number;
      /**
       * Status
       * @enum {string}
       */
      status: 'new' | 'attach';
      /** Dive Number */
      dive_number: number | null;
      /** Candidates */
      candidates: components['schemas']['ImportCandidateOut'][];
      /** Suggested */
      suggested: number | null;
    };
    /**
     * ImportRecordOut
     * @description One past import as the import page lists it; ``created_at`` is ISO 8601 as stored.
     */
    ImportRecordOut: {
      /** Id */
      id: string;
      /** Format */
      format: string;
      /** Original Name */
      original_name: string;
      /** Created At */
      created_at: string;
      /** Created */
      created: number[];
      /** Updated */
      updated: number[];
      /** Url */
      url: string;
    };
    /**
     * ImportResult
     * @description What an import did, or with ``dry_run`` what it would do; nothing is written then.
     *
     *     ``created`` lists the numbers of the new draft dives (on a dry run the numbers they would
     *     get), ``updated`` the dives a profile was attached to, ``skipped`` the dives already
     *     complete. ``dives_in_file`` counts the dives read, ``first_date``/``last_date`` span them.
     *     On a dry run ``import_id`` is empty and ``sites`` lists the sites that would be created.
     *     A dive computer export lists its dives in ``dives``, oldest first. A Subsurface file lists
     *     in ``matches`` the dives that agree with a logged one in number or start only.
     */
    ImportResult: {
      /** Import Id */
      import_id: string;
      /** Created */
      created: number[];
      /** Updated */
      updated: number[];
      /** Skipped */
      skipped: number;
      /** Sites Created */
      sites_created: number;
      /**
       * Sites Matched
       * @default 0
       */
      sites_matched: number;
      /** Sites */
      sites: components['schemas']['ImportSiteOut'][];
      /**
       * Dry Run
       * @default false
       */
      dry_run: boolean;
      /**
       * Dives In File
       * @default 0
       */
      dives_in_file: number;
      /** First Date */
      first_date: string | null;
      /** Last Date */
      last_date: string | null;
      /** Dives */
      dives: components['schemas']['ImportDiveOut'][];
      /** Matches */
      matches: components['schemas']['ImportMatchOut'][];
    };
    /**
     * ImportSiteOut
     * @description How one imported site resolved: matched to an existing site, or created as personal.
     *
     *     ``matched_by`` is the rule that found the match; ``distance_m`` (whole metres) is set
     *     whenever both the import and the matched site are placed.
     */
    ImportSiteOut: {
      /** Subsurface Uuid */
      subsurface_uuid: string | null;
      /** Name */
      name: string;
      /** Site Id */
      site_id: string;
      /**
       * Outcome
       * @enum {string}
       */
      outcome: 'matched' | 'created';
      /** Matched By */
      matched_by: ('uuid' | 'name' | 'alias' | 'distance') | null;
      /** Distance M */
      distance_m: number | null;
      /**
       * Origin
       * @enum {string}
       */
      origin: 'log' | 'commons' | 'fork';
    };
    /**
     * LicenceOut
     * @description A licence a photo of someone else may carry: allowlisted id, name and deed URL.
     */
    LicenceOut: {
      /** Id */
      id: string;
      /** Name */
      name: string;
      /** Url */
      url: string;
    };
    /** MagicLinkRequest */
    MagicLinkRequest: {
      /**
       * Email
       * Format: email
       */
      email: string;
    };
    /**
     * MagicLinkSent
     * @description The answer to a sign-in request: how many minutes a mailed link works.
     */
    MagicLinkSent: {
      /**
       * Status
       * @default sent
       */
      status: string;
      /** Valid Minutes */
      valid_minutes: number;
    };
    /**
     * MapArea
     * @description A closed shape: the shore, a depth band, coral, sand or a wreck footprint.
     */
    'MapArea-Input': {
      /** Id */
      id: string;
      /**
       * Kind
       * @default outline
       * @enum {string}
       */
      kind?:
        'outline' | 'depth' | 'shallows' | 'coral' | 'sand' | 'wall' | 'wreck' | 'reeds' | 'other';
      /**
       * Label
       * @default
       */
      label?: string;
      /** Depth */
      depth?: number | null;
      /** Points */
      points?: components['schemas']['MapPoint'][];
      /** Label Dx */
      label_dx?: number | null;
      /** Label Dy */
      label_dy?: number | null;
    };
    /**
     * MapArea
     * @description A closed shape: the shore, a depth band, coral, sand or a wreck footprint.
     */
    'MapArea-Output': {
      /** Id */
      id: string;
      /**
       * Kind
       * @default outline
       * @enum {string}
       */
      kind:
        'outline' | 'depth' | 'shallows' | 'coral' | 'sand' | 'wall' | 'wreck' | 'reeds' | 'other';
      /**
       * Label
       * @default
       */
      label: string;
      /** Depth */
      depth: number | null;
      /** Points */
      points: components['schemas']['MapPoint'][];
      /** Label Dx */
      label_dx?: number | null;
      /** Label Dy */
      label_dy?: number | null;
    };
    /**
     * MapChangeDive
     * @description What saving a map does to one dive: its overlay on the map of now and on the new one.
     */
    MapChangeDive: {
      /** Number */
      number: number;
      /** Title */
      title: string;
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Visibility */
      visibility: string;
      /**
       * State
       * @enum {string}
       */
      state: 'as-drawn' | 'follows' | 'look';
      /** Reason */
      reason: string;
      before: components['schemas']['PlacedOverlay'];
      after: components['schemas']['PlacedOverlay'];
    };
    /**
     * MapChangeOut
     * @description What saving a map does to the dives drawn on it; nothing was saved.
     *
     *     ``follow`` dives need nothing, ``look`` dives need a look; those come first in ``dives``.
     */
    MapChangeOut: {
      /** Follow */
      follow: number;
      /** Look */
      look: number;
      /** Dives */
      dives: components['schemas']['MapChangeDive'][];
    };
    /**
     * MapDiveOut
     * @description A dive with an overlay on a map, and how that stands.
     */
    MapDiveOut: {
      /** Number */
      number: number;
      /** Title */
      title: string;
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Visibility */
      visibility: string;
      /**
       * State
       * @enum {string}
       */
      state: 'as-drawn' | 'follows' | 'look';
      /** Reason */
      reason: string;
    };
    /** MapEdge */
    'MapEdge-Input': {
      /** From */
      from: string;
      /** To */
      to: string;
      /** Distance */
      distance?: number | null;
      /** Azimuth */
      azimuth?: number | null;
      /**
       * Note
       * @default
       */
      note?: string;
      /**
       * Style
       * @default line
       * @enum {string}
       */
      style?: 'line' | 'jump' | 'unsurveyed' | 'route';
    };
    /** MapEdge */
    'MapEdge-Output': {
      /** From */
      from: string;
      /** To */
      to: string;
      /** Distance */
      distance: number | null;
      /** Azimuth */
      azimuth: number | null;
      /**
       * Note
       * @default
       */
      note: string;
      /**
       * Style
       * @default line
       * @enum {string}
       */
      style: 'line' | 'jump' | 'unsurveyed' | 'route';
    };
    /** MapEdgeRef */
    MapEdgeRef: {
      /** From */
      from: string;
      /** To */
      to: string;
    };
    /**
     * MapInUseOut
     * @description Why a map cannot be deleted: the dives with an overlay on it.
     */
    MapInUseOut: {
      /** Detail */
      detail: string;
      /** Dives */
      dives: components['schemas']['MapDiveOut'][];
    };
    /**
     * MapLine
     * @description An open or closed polyline: a shoreline, a depth contour, a dive path, a wall.
     *
     *     ``on`` holds, per point, the id of the object or station the point is tied to, or null; the
     *     editor moves the point along. ``points`` always has the place itself.
     */
    'MapLine-Input': {
      /** Id */
      id: string;
      /**
       * Kind
       * @default path
       * @enum {string}
       */
      kind?: 'shoreline' | 'depth' | 'path' | 'wall' | 'pipe' | 'line';
      /**
       * Label
       * @default
       */
      label?: string;
      /** Depth */
      depth?: number | null;
      /**
       * Closed
       * @default false
       */
      closed?: boolean;
      /** Points */
      points?: components['schemas']['MapPoint'][];
      /** On */
      on?: (string | null)[] | null;
      /** Label Dx */
      label_dx?: number | null;
      /** Label Dy */
      label_dy?: number | null;
    };
    /**
     * MapLine
     * @description An open or closed polyline: a shoreline, a depth contour, a dive path, a wall.
     *
     *     ``on`` holds, per point, the id of the object or station the point is tied to, or null; the
     *     editor moves the point along. ``points`` always has the place itself.
     */
    'MapLine-Output': {
      /** Id */
      id: string;
      /**
       * Kind
       * @default path
       * @enum {string}
       */
      kind: 'shoreline' | 'depth' | 'path' | 'wall' | 'pipe' | 'line';
      /**
       * Label
       * @default
       */
      label: string;
      /** Depth */
      depth: number | null;
      /**
       * Closed
       * @default false
       */
      closed: boolean;
      /** Points */
      points: components['schemas']['MapPoint'][];
      /** On */
      on?: (string | null)[] | null;
      /** Label Dx */
      label_dx?: number | null;
      /** Label Dy */
      label_dy?: number | null;
    };
    /**
     * MapNode
     * @description A station or object on a site map.
     *
     *     ``turn`` is how many degrees an object is turned clockwise on the drawing (without it the
     *     sign stays upright) and ``size`` its longest side in metres.
     */
    'MapNode-Input': {
      /** Id */
      id: string;
      /** X */
      x: number;
      /** Y */
      y: number;
      /**
       * Type
       * @default station
       * @enum {string}
       */
      type?:
        | 'entrance'
        | 'station'
        | 't'
        | 'jump'
        | 'restriction'
        | 'end'
        | 'air'
        | 'marker'
        | 'entry'
        | 'platform'
        | 'wreck'
        | 'object'
        | 'buoy'
        | 'hazard'
        | 'poi';
      /**
       * Label
       * @default
       */
      label?: string;
      /** Depth */
      depth?: number | null;
      /** Object Kind */
      object_kind?:
        | (
            | 'bus'
            | 'car'
            | 'plane'
            | 'boat'
            | 'wreck'
            | 'platform'
            | 'wipkip'
            | 'statue'
            | 'container'
            | 'pipe'
            | 'tree'
            | 'ladder'
            | 'cage'
            | 'net'
            | 'anchor'
            | 'pinnacle'
            | 'house'
            | 'caravan'
            | 'lighthouse'
            | 'machine'
            | 'ruin'
            | 'gate'
            | 'reel'
            | 'postbox'
            | 'bridge'
            | 'shark'
            | 'hopper'
            | 'truck'
            | 'turtle'
            | 'bicycle'
            | 'motorbike'
            | 'tractor'
            | 'mobility'
            | 'train'
            | 'tank'
            | 'icecream'
            | 'sailboat'
            | 'rowboat'
            | 'speedboat'
            | 'submarine'
            | 'helicopter'
            | 'raft'
            | 'propeller'
            | 'mast'
            | 'funnel'
            | 'engine'
            | 'gun'
            | 'hatch'
            | 'buoy'
            | 'rack'
            | 'ring'
            | 'bell'
            | 'helmet'
            | 'cylinder'
            | 'scooter'
            | 'bathtub'
            | 'toilet'
            | 'chair'
            | 'table'
            | 'phonebox'
            | 'piano'
            | 'computer'
            | 'tent'
            | 'barbecue'
            | 'barrel'
            | 'tyres'
            | 'reefball'
            | 'block'
            | 'bricks'
            | 'beams'
            | 'poles'
            | 'amphora'
            | 'sticks'
            | 'rocket'
            | 'pyramid'
            | 'pillar'
            | 'roadsign'
            | 'sign'
            | 'chest'
            | 'skeleton'
            | 'gnome'
            | 'boulder'
            | 'coral'
            | 'trunk'
            | 'reeds'
            | 'spring'
            | 'shells'
            | 'fish'
            | 'pike'
            | 'eel'
            | 'crab'
            | 'seal'
            | 'ray'
            | 'text'
            | 'other'
          )
        | string
        | null;
      /** Left */
      left?: number | null;
      /** Right */
      right?: number | null;
      /** Color */
      color?: string | null;
      /** Turn */
      turn?: number | null;
      /** Size */
      size?: number | null;
      /** Label Dx */
      label_dx?: number | null;
      /** Label Dy */
      label_dy?: number | null;
    };
    /**
     * MapNode
     * @description A station or object on a site map.
     *
     *     ``turn`` is how many degrees an object is turned clockwise on the drawing (without it the
     *     sign stays upright) and ``size`` its longest side in metres.
     */
    'MapNode-Output': {
      /** Id */
      id: string;
      /** X */
      x: number;
      /** Y */
      y: number;
      /**
       * Type
       * @default station
       * @enum {string}
       */
      type:
        | 'entrance'
        | 'station'
        | 't'
        | 'jump'
        | 'restriction'
        | 'end'
        | 'air'
        | 'marker'
        | 'entry'
        | 'platform'
        | 'wreck'
        | 'object'
        | 'buoy'
        | 'hazard'
        | 'poi';
      /**
       * Label
       * @default
       */
      label: string;
      /** Depth */
      depth: number | null;
      /** Object Kind */
      object_kind:
        | (
            | 'bus'
            | 'car'
            | 'plane'
            | 'boat'
            | 'wreck'
            | 'platform'
            | 'wipkip'
            | 'statue'
            | 'container'
            | 'pipe'
            | 'tree'
            | 'ladder'
            | 'cage'
            | 'net'
            | 'anchor'
            | 'pinnacle'
            | 'house'
            | 'caravan'
            | 'lighthouse'
            | 'machine'
            | 'ruin'
            | 'gate'
            | 'reel'
            | 'postbox'
            | 'bridge'
            | 'shark'
            | 'hopper'
            | 'truck'
            | 'turtle'
            | 'bicycle'
            | 'motorbike'
            | 'tractor'
            | 'mobility'
            | 'train'
            | 'tank'
            | 'icecream'
            | 'sailboat'
            | 'rowboat'
            | 'speedboat'
            | 'submarine'
            | 'helicopter'
            | 'raft'
            | 'propeller'
            | 'mast'
            | 'funnel'
            | 'engine'
            | 'gun'
            | 'hatch'
            | 'buoy'
            | 'rack'
            | 'ring'
            | 'bell'
            | 'helmet'
            | 'cylinder'
            | 'scooter'
            | 'bathtub'
            | 'toilet'
            | 'chair'
            | 'table'
            | 'phonebox'
            | 'piano'
            | 'computer'
            | 'tent'
            | 'barbecue'
            | 'barrel'
            | 'tyres'
            | 'reefball'
            | 'block'
            | 'bricks'
            | 'beams'
            | 'poles'
            | 'amphora'
            | 'sticks'
            | 'rocket'
            | 'pyramid'
            | 'pillar'
            | 'roadsign'
            | 'sign'
            | 'chest'
            | 'skeleton'
            | 'gnome'
            | 'boulder'
            | 'coral'
            | 'trunk'
            | 'reeds'
            | 'spring'
            | 'shells'
            | 'fish'
            | 'pike'
            | 'eel'
            | 'crab'
            | 'seal'
            | 'ray'
            | 'text'
            | 'other'
          )
        | string
        | null;
      /** Left */
      left: number | null;
      /** Right */
      right: number | null;
      /** Color */
      color: string | null;
      /** Turn */
      turn?: number | null;
      /** Size */
      size?: number | null;
      /** Label Dx */
      label_dx?: number | null;
      /** Label Dy */
      label_dy?: number | null;
    };
    /**
     * MapOrigin
     * @description Where (0, 0) of the drawing sits on the earth.
     */
    MapOrigin: {
      /** Lat */
      lat: number;
      /** Lon */
      lon: number;
    };
    /** MapPoint */
    MapPoint: {
      /** X */
      x: number;
      /** Y */
      y: number;
    };
    /**
     * MapRef
     * @description One map a site page can show, from any of the three collections.
     *
     *     ``needs_look`` counts the dives whose overlay on a drawn map needs a look; the owner's alone.
     */
    MapRef: {
      /** Ref */
      ref: string;
      /**
       * Collection
       * @enum {string}
       */
      collection: 'seed' | 'drawn' | 'reference';
      /** Title */
      title: string;
      /** Url */
      url: string | null;
      /**
       * Public
       * @default true
       */
      public: boolean;
      /** Credit */
      credit: string | null;
      /** Warning */
      warning: string | null;
      drawn: components['schemas']['SiteMapOut'] | null;
      /** Needs Look */
      needs_look?: number | null;
    };
    /**
     * MapSite
     * @description A site marker; an atlas site the owner never dived has 0 dives and no years.
     */
    MapSite: {
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /** Country Code */
      country_code: string;
      /** Lat */
      lat: number;
      /** Lon */
      lon: number;
      /** Dives */
      dives: number;
      /** Minutes */
      minutes: number;
      /** Site Type */
      site_type: string;
      /** Max Depth M */
      max_depth_m: number;
      /** First Year */
      first_year: number | null;
      /** Last Year */
      last_year: number | null;
    };
    /**
     * MapUnderlay
     * @description A map shown beneath the canvas while drawing; never part of the rendered result.
     */
    'MapUnderlay-Input': {
      /** Ref */
      ref: string;
      /**
       * Scale
       * @default 1
       */
      scale?: number;
      /**
       * Dx
       * @default 0
       */
      dx?: number;
      /**
       * Dy
       * @default 0
       */
      dy?: number;
      /**
       * Rotation
       * @default 0
       */
      rotation?: number;
      /**
       * Opacity
       * @default 0.5
       */
      opacity?: number;
    };
    /**
     * MapUnderlay
     * @description A map shown beneath the canvas while drawing; never part of the rendered result.
     */
    'MapUnderlay-Output': {
      /** Ref */
      ref: string;
      /**
       * Scale
       * @default 1
       */
      scale: number;
      /**
       * Dx
       * @default 0
       */
      dx: number;
      /**
       * Dy
       * @default 0
       */
      dy: number;
      /**
       * Rotation
       * @default 0
       */
      rotation: number;
      /**
       * Opacity
       * @default 0.5
       */
      opacity: number;
    };
    /**
     * MapVersionOut
     * @description One revision of a drawn map in the history; ``current`` marks the one in use.
     */
    MapVersionOut: {
      /** Revision */
      revision: number;
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Author */
      author: string | null;
      /** Note */
      note: string;
      /** Current */
      current: boolean;
    };
    /**
     * MarkdownPreviewIn
     * @description Markdown to render.
     */
    MarkdownPreviewIn: {
      /**
       * Md
       * @default
       */
      md?: string;
    };
    /**
     * MarkdownPreviewOut
     * @description The Markdown as the public pages render it: sanitised HTML.
     */
    MarkdownPreviewOut: {
      /** Html */
      html: string;
    };
    /** Me */
    Me: {
      /** Email */
      email: string;
      /** Expires At */
      expires_at: string;
    };
    /**
     * NearbyCommonsSite
     * @description A commons site this log does not use yet that may be the one being created.
     */
    NearbyCommonsSite: {
      /** Site Id */
      site_id: string;
      /** Name */
      name: string;
      /** Country */
      country: string | null;
      /** Type */
      type: string;
      /** Area */
      area: string | null;
      /** Lat */
      lat: number | null;
      /** Lon */
      lon: number | null;
      /**
       * Matched By
       * @enum {string}
       */
      matched_by: 'name' | 'alias' | 'distance';
      /** Distance M */
      distance_m: number | null;
    };
    /**
     * NearbyLogSite
     * @description A site of this log that may be the one being created.
     *
     *     ``matched_by`` is the rule that found it; ``distance_m`` (whole metres) is set when both
     *     the site and the point are placed.
     */
    NearbyLogSite: {
      /** Site Id */
      site_id: string;
      /** Name */
      name: string;
      /** Country */
      country: string | null;
      /** Type */
      type: string;
      /** Lat */
      lat: number | null;
      /** Lon */
      lon: number | null;
      /**
       * Matched By
       * @enum {string}
       */
      matched_by: 'name' | 'alias' | 'distance';
      /** Distance M */
      distance_m: number | null;
      /**
       * Origin
       * @enum {string}
       */
      origin: 'log' | 'commons' | 'fork';
      /** Dives */
      dives: number;
    };
    /**
     * NearbySite
     * @description Another exactly-placed site within walking-or-short-drive distance of a site.
     */
    NearbySite: {
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /** Country Code */
      country_code: string;
      /** Site Type */
      site_type: string;
      /** Lat */
      lat: number;
      /** Lon */
      lon: number;
      /** Distance Km */
      distance_km: number;
      /** Dives */
      dives: number;
    };
    /**
     * NearbySitesOut
     * @description Possible duplicates of a site being created, nearest first, in the log and the commons.
     */
    NearbySitesOut: {
      /** Log */
      log: components['schemas']['NearbyLogSite'][];
      /** Commons */
      commons: components['schemas']['NearbyCommonsSite'][];
    };
    /** NextDiveNumber */
    NextDiveNumber: {
      /** Number */
      number: number;
    };
    /**
     * OldMapOut
     * @description As much of the map at an overlay's revision as placing the overlay needs; no names.
     *
     *     ``known`` is False when the revision could not be found any more. ``size`` counts the
     *     stations, objects, lines and areas of the whole old map.
     */
    OldMapOut: {
      /**
       * Known
       * @default true
       */
      known: boolean;
      /**
       * Size
       * @default 0
       */
      size: number;
      /** Renamed */
      renamed: {
        [key: string]: string;
      };
      /** Nodes */
      nodes: components['schemas']['OldStation'][];
      /** Edges */
      edges: components['schemas']['MapEdgeRef'][];
      /** Lines */
      lines: components['schemas']['OldShape'][];
      /** Areas */
      areas: components['schemas']['OldShape'][];
    };
    /** OldPoint */
    OldPoint: {
      /** X */
      x: number;
      /** Y */
      y: number;
    };
    /** OldShape */
    OldShape: {
      /** Id */
      id: string;
      /** Points */
      points: components['schemas']['OldPoint'][];
    };
    /** OldStation */
    OldStation: {
      /** X */
      x: number;
      /** Y */
      y: number;
      /** Id */
      id: string;
    };
    /**
     * OverlayEdgeAnchor
     * @description A spot on the line between two stations; ``at`` runs from 0 at ``from`` to 1 at ``to``.
     */
    OverlayEdgeAnchor: {
      /** From */
      from: string;
      /** To */
      to: string;
      /** At */
      at: number;
    };
    /**
     * OverlayHelp
     * @description How a dive's overlay stands on its map, with what the kit needs to place it.
     *
     *     ``was`` is None when the map did not change since. With ``old_map`` the map was drawn anew:
     *     the dive comes with the map it was drawn on, or, where only the map of now is given, its
     *     overlay does not belong on that.
     */
    OverlayHelp: {
      /**
       * State
       * @enum {string}
       */
      state: 'as-drawn' | 'follows' | 'look';
      /**
       * Reason
       * @default
       */
      reason: string;
      was: components['schemas']['OldMapOut'] | null;
      /**
       * Old Map
       * @default false
       */
      old_map: boolean;
    };
    /**
     * OverlayLeg
     * @description A leg that is not plain swimming: the one that starts at point ``at`` of its part.
     *
     *     ``kind`` is ``scooter`` or ``surface``; one this version does not know is kept.
     */
    OverlayLeg: {
      /** At */
      at: number;
      /** Kind */
      kind: string;
    };
    /**
     * OverlayPart
     * @description One unbroken piece of what was dived, as drawn, in swim order.
     */
    OverlayPart: {
      /** Id */
      id: string;
      /** Points */
      points: components['schemas']['OverlayPoint'][];
      /** Legs */
      legs?: components['schemas']['OverlayLeg'][] | null;
      /** Closed */
      closed?: boolean | null;
    };
    /**
     * OverlayPoint
     * @description A point of an overlay: where it was drawn, in map metres, and what it hangs on.
     */
    OverlayPoint: {
      /** Node */
      node?: string | null;
      edge?: components['schemas']['OverlayEdgeAnchor'] | null;
      /** On */
      on?: string[] | null;
      /** X */
      x: number;
      /** Y */
      y: number;
    };
    /**
     * OverlayTurn
     * @description Where the dive turned: a point of a part, by its place in the list.
     */
    OverlayTurn: {
      /** Part */
      part: string;
      /** Point */
      point: number;
    };
    /**
     * PersonDetail
     * @description A buddy's page: the person and the dives, places, years and trips we shared.
     */
    PersonDetail: {
      person: components['schemas']['PersonOut'];
      /** Countries */
      countries: components['schemas']['CountryStat'][];
      /** Dives */
      dives: components['schemas']['DiveListItem'][];
      /** Map Sites */
      map_sites: components['schemas']['MapSite'][];
      /** Years */
      years: components['schemas']['YearStat'][];
      /** Trips */
      trips: components['schemas']['TripTogether'][];
    };
    /** PersonIn */
    PersonIn: {
      /** First Name */
      first_name: string;
      /** Last Name */
      last_name?: string | null;
      /** Alias */
      alias?: string | null;
      /** Aliases */
      aliases?: string[];
      /** Email */
      email?: string | null;
      /**
       * Display
       * @default alias-or-first
       * @enum {string}
       */
      display?: 'alias-or-first' | 'full' | 'hidden';
      /** Notes */
      notes?: string | null;
      /** Bio Md */
      bio_md?: string | null;
    };
    /** PersonOut */
    PersonOut: {
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /** Avatar Url */
      avatar_url: string | null;
      /**
       * Bio Md
       * @default
       */
      bio_md: string;
      stats: components['schemas']['PersonStats'];
      /** Countries */
      countries: string[];
      private: components['schemas']['PersonPrivate'] | null;
      /**
       * Bio Html
       * @description The bio as sanitised HTML.
       */
      readonly bio_html: string;
    };
    /** PersonPrivate */
    PersonPrivate: {
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /** Avatar Url */
      avatar_url: string | null;
      /** Id */
      id: string;
      /** First Name */
      first_name: string;
      /** Last Name */
      last_name: string | null;
      /** Alias */
      alias: string | null;
      /** Aliases */
      aliases: string[];
      /** Email */
      email: string | null;
      /** Display */
      display: string;
      /** Notes */
      notes: string | null;
      /** Dives */
      dives: number;
    };
    /** PersonPublic */
    PersonPublic: {
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /** Avatar Url */
      avatar_url: string | null;
    };
    /** PersonStats */
    PersonStats: {
      /** Dives */
      dives: number;
      /** Minutes */
      minutes: number;
      /** Max Depth M */
      max_depth_m: number;
      /** Longest Min */
      longest_min: number;
      /** Coldest C */
      coldest_c: number | null;
      /** First Dive */
      first_dive: string | null;
      /** Last Dive */
      last_dive: string | null;
      /** Countries */
      countries: number;
      /** Sites */
      sites: number;
    };
    /**
     * PinState
     * @description How a personal overlay or fork relates to the current commons revision of its site.
     */
    PinState: {
      /** Pinned Revision */
      pinned_revision: number | null;
      /** Current Revision */
      current_revision: number;
      /** Stale */
      stale: boolean;
    };
    /** PlacedLeg */
    PlacedLeg: {
      /**
       * How
       * @enum {string}
       */
      how: 'follows' | 'drawn';
      /** Source */
      source: number;
      /** Kind */
      kind?: string | null;
    };
    /**
     * PlacedOverlay
     * @description An overlay on the map as it is now; ``reason`` says why it needs a look, else empty.
     */
    PlacedOverlay: {
      /**
       * State
       * @enum {string}
       */
      state: 'as-drawn' | 'follows' | 'look';
      /** Code */
      code: ('anew' | 'gone' | 'differs' | 'moved' | 'unknown') | null;
      /** Reason */
      reason: string;
      /** Parts */
      parts: components['schemas']['PlacedPart'][];
      /** Pins */
      pins: components['schemas']['DiveMapPin-Output'][];
      turn: components['schemas']['PlacedTurn'] | null;
      moved: components['schemas']['Similarity'];
    };
    /**
     * PlacedPart
     * @description A piece to draw in one stroke: a leg runs from the point at its place to the next one.
     */
    PlacedPart: {
      /** Id */
      id: string;
      /** Points */
      points: components['schemas']['PlacedPoint'][];
      /** Legs */
      legs: components['schemas']['PlacedLeg'][];
    };
    /**
     * PlacedPoint
     * @description ``node`` is the station of the map of now, ``source`` the point of the overlay's part.
     */
    PlacedPoint: {
      /** X */
      x: number;
      /** Y */
      y: number;
      /** Node */
      node?: string | null;
      /** Source */
      source?: number | null;
    };
    /**
     * PlacedTurn
     * @description ``part`` and ``point`` say where in ``parts``; None for a turn that is off the route.
     */
    PlacedTurn: {
      /** X */
      x: number;
      /** Y */
      y: number;
      /** Node */
      node?: string | null;
      /** Part */
      part: number | null;
      /** Point */
      point: number | null;
    };
    /** Price */
    'Price-Input': {
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Amount */
      amount: number;
      /**
       * Currency
       * @default EUR
       */
      currency?: string;
      /**
       * Note
       * @default
       */
      note?: string;
    } & {
      [key: string]: unknown;
    };
    /** Price */
    'Price-Output': {
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Amount */
      amount: number;
      /**
       * Currency
       * @default EUR
       */
      currency: string;
      /**
       * Note
       * @default
       */
      note: string;
    } & {
      [key: string]: unknown;
    };
    /** ProfileMeta */
    ProfileMeta: {
      /** Gf */
      gf: string | null;
      /** Deco Model */
      deco_model: string | null;
      /**
       * Deco
       * @default false
       */
      deco: boolean;
      /** Gas Switches */
      gas_switches: unknown[][];
      /** Surface Breaks */
      surface_breaks: number[][];
      /** Temp Min C */
      temp_min_c: number | null;
      /** Temp Max C */
      temp_max_c: number | null;
      /** Sample Interval S */
      sample_interval_s: number | null;
      /** Partial */
      partial: string | null;
      /** Samples */
      samples: number | null;
      /** Deco Min */
      deco_min: number | null;
      /** Deepest Stop M */
      deepest_stop_m: number | null;
      /** First Stop S */
      first_stop_s: number | null;
      /** Max Ascent M Min */
      max_ascent_m_min: number | null;
      /** Max Descent M Min */
      max_descent_m_min: number | null;
      /** Time At Max S */
      time_at_max_s: number | null;
    };
    /** ProfileSample */
    'ProfileSample-Input': {
      /** T */
      t: number;
      /** D */
      d: number;
      /** Temp */
      temp?: number | null;
      /** Ndl */
      ndl?: number | null;
      /** Stop */
      stop?: number | null;
      /** Tts */
      tts?: number | null;
    };
    /** ProfileSample */
    'ProfileSample-Output': {
      /** T */
      t: number;
      /** D */
      d: number;
      /** Temp */
      temp: number | null;
      /** Ndl */
      ndl: number | null;
      /** Stop */
      stop: number | null;
      /** Tts */
      tts: number | null;
    };
    /** RecordDive */
    RecordDive: {
      /** Number */
      number: number;
      /** Title */
      title: string;
      /** Value */
      value: number;
      /** Site */
      site: string | null;
    };
    /** RegionIn */
    RegionIn: {
      /** Id */
      id: string;
      /** Name */
      name: string;
      /** Country */
      country?: string | null;
      /** Waters */
      waters?: string[];
      /**
       * Body Md
       * @default
       */
      body_md?: string;
    };
    /** RegionOut */
    RegionOut: {
      /** Id */
      id: string;
      /** Name */
      name: string;
      /** Country */
      country: string | null;
      /** Country Code */
      country_code: string;
      /** Waters */
      waters: string[];
      /**
       * Body Md
       * @default
       */
      body_md: string;
      /** Sites */
      sites: components['schemas']['RegionSite'][];
      /**
       * Dives
       * @default 0
       */
      dives: number;
      stats: components['schemas']['RegionStats'] | null;
      /** Map Sites */
      map_sites: components['schemas']['MapSite'][];
      /**
       * Body Html
       * @description The region text as sanitised HTML.
       */
      readonly body_html: string;
    };
    /**
     * RegionSite
     * @description A site in a region's list; ``dives`` counts the dives the viewer may see, 0 if undived.
     */
    RegionSite: {
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /** Country Code */
      country_code: string;
      /** Country Name */
      country_name: string;
      /** Region */
      region: string | null;
      /** Area */
      area: string | null;
      /** Lat */
      lat: number | null;
      /** Lon */
      lon: number | null;
      /** Site Type */
      site_type: string;
      /** Water */
      water: string | null;
      /** Dives */
      dives: number;
    };
    /**
     * RegionStats
     * @description The small stats band on a region page, over the dives the viewer may see.
     */
    RegionStats: {
      /** Dives */
      dives: number;
      /** Sites */
      sites: number;
      /** Minutes */
      minutes: number;
      /** Max Depth M */
      max_depth_m: number | null;
      /** First Year */
      first_year: number | null;
      /** Last Year */
      last_year: number | null;
      top_site: components['schemas']['SiteRef'] | null;
    };
    /** RepoStatus */
    RepoStatus: {
      /** State */
      state: string;
      /**
       * Ahead
       * @default 0
       */
      ahead: number;
      /**
       * Behind
       * @default 0
       */
      behind: number;
      /** Head */
      head: string | null;
      /**
       * Dirty
       * @default false
       */
      dirty: boolean;
      /** Last Push At */
      last_push_at: string | null;
      /** Last Error */
      last_error: string | null;
      /** Load Errors */
      load_errors: string[];
      /** Notices */
      notices: string[];
      /** Commons Head */
      commons_head: string | null;
      /** Commons State */
      commons_state: string | null;
    };
    /**
     * SameDayDive
     * @description Another dive logged on the same day, for the context strip.
     */
    SameDayDive: {
      /** Number */
      number: number;
      /** Site Name */
      site_name: string | null;
      /** Time In */
      time_in: string | null;
    };
    /**
     * SignCount
     * @description How many of the buddies asked to sign a dive did; a buddy who signed counts as asked.
     */
    SignCount: {
      /** Signed */
      signed: number;
      /** Asked */
      asked: number;
    };
    /**
     * SignIn
     * @description A buddy's note: a comment, a drawing, or both, and whether visitors may see it.
     *
     *     Points are rounded to whole numbers, a lone surrogate (which no file can hold) becomes a
     *     question mark, and an empty comment or drawing counts as none.
     */
    SignIn: {
      /** Comment */
      comment?: string | null;
      /** Strokes */
      strokes?: [number, number][][] | null;
      /**
       * Public
       * @default true
       */
      public?: boolean;
    };
    /**
     * SignLinkOut
     * @description A buddy's new sign link for the owner to pass on, and every buddy's request afterwards.
     */
    SignLinkOut: {
      /** Url */
      url: string;
      /**
       * Expires At
       * Format: date-time
       */
      expires_at: string;
      /** Sign Requests */
      sign_requests: components['schemas']['SignRequestOut'][];
    };
    /**
     * SignPageOut
     * @description What the mailed link opens: the dive as visitors see it, and the buddy's own note.
     *
     *     ``state`` is ``used`` once the buddy signed; the link keeps showing the dive until it
     *     expires. ``dive`` has no links to other dives.
     */
    SignPageOut: {
      /**
       * State
       * @enum {string}
       */
      state: 'open' | 'used';
      signer: components['schemas']['Signer'];
      /**
       * Expires At
       * Format: date-time
       */
      expires_at: string;
      note: components['schemas']['BuddyNoteOut'] | null;
      dive: components['schemas']['DiveOut'];
    };
    /**
     * SignRequestOut
     * @description Where asking one buddy to sign the dive stands; ``person`` is the buddy's slug.
     *
     *     ``signed`` wins once the buddy's note exists. ``sent_at`` and ``expires_at`` describe the
     *     last invite mailed, ``signed_at`` the note.
     */
    SignRequestOut: {
      /** Person */
      person: string;
      /**
       * State
       * @enum {string}
       */
      state: 'none' | 'open' | 'expired' | 'signed' | 'no_email';
      /** Sent At */
      sent_at: string | null;
      /** Expires At */
      expires_at: string | null;
      /** Signed At */
      signed_at: string | null;
    };
    /**
     * SignRequestsIn
     * @description Whom to mail a link to sign the dive.
     *
     *     Without ``resend`` only buddies never asked are mailed (all buddies when ``people`` is
     *     None). ``resend`` mails the named ``people`` a new link, and the old one stops working.
     */
    SignRequestsIn: {
      /** People */
      people?: string[] | null;
      /**
       * Resend
       * @default false
       */
      resend?: boolean;
    };
    /**
     * SignRequestsOut
     * @description Who was mailed (slugs), who was not and why, and every buddy's request afterwards.
     */
    SignRequestsOut: {
      /** Sent */
      sent: string[];
      /** Skipped */
      skipped: components['schemas']['SignSkip'][];
      /** Sign Requests */
      sign_requests: components['schemas']['SignRequestOut'][];
    };
    /**
     * SignSkip
     * @description A buddy who got no mail, and why.
     */
    SignSkip: {
      /** Person */
      person: string;
      /**
       * Reason
       * @enum {string}
       */
      reason: 'open' | 'expired' | 'signed' | 'no_email' | 'not_a_buddy';
    };
    /** SignedOut */
    SignedOut: {
      note: components['schemas']['BuddyNoteOut'];
    };
    /**
     * Signer
     * @description The buddy a sign link is for; ``public_name`` is what visitors see, None when hidden.
     */
    Signer: {
      /** Slug */
      slug: string;
      /** First Name */
      first_name: string;
      /** Public Name */
      public_name: string | null;
    };
    /**
     * Similarity
     * @description ``x' = a*x - b*y + dx`` and ``y' = b*x + a*y + dy``: a move, turn and scale.
     */
    Similarity: {
      /**
       * A
       * @default 1
       */
      a: number;
      /**
       * B
       * @default 0
       */
      b: number;
      /**
       * Dx
       * @default 0
       */
      dx: number;
      /**
       * Dy
       * @default 0
       */
      dy: number;
    };
    /**
     * SiteDetail
     * @description A site page: the site, the dives the viewer may see there, and what surrounds it.
     */
    SiteDetail: {
      site: components['schemas']['SiteOut'];
      /** Dives */
      dives: components['schemas']['DiveListItem'][];
      /** People */
      people: components['schemas']['PersonPublic'][];
      /** Nearby */
      nearby: components['schemas']['NearbySite'][];
      /** Routes */
      routes: components['schemas']['SiteDiveRoute'][];
    };
    /**
     * SiteDiveRoute
     * @description One logged dive's route on one of the site's drawn maps.
     */
    SiteDiveRoute: {
      /** Number */
      number: number;
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Title */
      title: string;
      annotation: components['schemas']['DiveMapAnnotation-Output'];
      overlay?: components['schemas']['OverlayHelp'] | null;
    };
    /**
     * SiteFieldsOut
     * @description How the fields of a commons site behave under a personal overlay.
     *
     *     ``objective`` fields need a fork to change, ``personal`` ones live in the overlay,
     *     ``additive`` ones add to the commons lists, ``preference`` ones may differ per log.
     */
    SiteFieldsOut: {
      /** Objective */
      objective: string[];
      /** Personal */
      personal: string[];
      /** Additive */
      additive: string[];
      /** Preference */
      preference: string[];
    };
    /**
     * SiteIn
     * @description A site as the editor sends it.
     *
     *     ``note`` says what changed; it becomes the changelog entry when an objective field changes
     *     (otherwise ``Update site <id>``) and is never stored on the site itself.
     */
    SiteIn: {
      /** Site Id */
      site_id: string;
      /** Name */
      name: string;
      /** Full Name */
      full_name?: string | null;
      /** Short Name */
      short_name?: string | null;
      /** Aliases */
      aliases?: string[];
      /** Region */
      region?: string | null;
      /** Country */
      country?: string | null;
      /** Area */
      area?: string | null;
      /** System */
      system?: string | null;
      /**
       * Type
       * @default sea
       */
      type?: string;
      /** Section Vocabulary */
      section_vocabulary?: string[];
      /** Lat */
      lat?: number | null;
      /** Lon */
      lon?: number | null;
      access?: components['schemas']['AccessPoint-Input'] | null;
      /**
       * Location Visibility
       * @default exact
       * @enum {string}
       */
      location_visibility?: 'exact' | 'region_only';
      /** Water */
      water?: ('salt' | 'fresh' | 'brackish') | null;
      /**
       * Halocline
       * @default false
       */
      halocline?: boolean;
      /** Halocline M */
      halocline_m?: number | null;
      /** Summary */
      summary?: string | null;
      /**
       * Description Md
       * @default
       */
      description_md?: string;
      /** Default Map */
      default_map?: string | null;
      /** Prices */
      prices?: components['schemas']['Price-Input'][];
      /** Sources */
      sources?: string[];
      /** Verified */
      verified?: string | null;
      /** Geo Source */
      geo_source?: string | null;
      /** Notes */
      notes?: string | null;
      /** Note */
      note?: string | null;
    };
    /**
     * SiteLastDive
     * @description The last dive at a site, for the values a new dive there starts from.
     */
    SiteLastDive: {
      /** Number */
      number: number;
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Section */
      section: string | null;
      /** Map Id */
      map_id: string | null;
      /** Water Temp C */
      water_temp_c: number | null;
      /** Surface Temp C */
      surface_temp_c: number | null;
      /** Air Temp C */
      air_temp_c: number | null;
      /** Visibility M */
      visibility_m: number | null;
    };
    /**
     * SiteMap
     * @description One drawing for a site.
     */
    SiteMap: {
      /**
       * Version
       * @default 3
       */
      version?: number;
      /**
       * Kind
       * @default stickmap
       * @enum {string}
       */
      kind?: 'stickmap' | 'sitemap';
      /**
       * Title
       * @default
       */
      title?: string;
      /**
       * North
       * @default 0
       */
      north?: number;
      /**
       * To Scale
       * @default true
       */
      to_scale?: boolean;
      /** Nodes */
      nodes?: components['schemas']['MapNode-Input'][];
      /** Edges */
      edges?: components['schemas']['MapEdge-Input'][];
      /** Areas */
      areas?: components['schemas']['MapArea-Input'][];
      /** Lines */
      lines?: components['schemas']['MapLine-Input'][];
      /**
       * Notes
       * @default
       */
      notes?: string;
      origin?: components['schemas']['MapOrigin'] | null;
      underlay?: components['schemas']['MapUnderlay-Input'] | null;
    };
    /**
     * SiteMapDraft
     * @description A drawn-map payload that is not saved yet; the same fields as ``SiteMap``.
     */
    SiteMapDraft: {
      /**
       * Version
       * @default 3
       */
      version: number;
      /**
       * Kind
       * @default stickmap
       * @enum {string}
       */
      kind: 'stickmap' | 'sitemap';
      /**
       * Title
       * @default
       */
      title: string;
      /**
       * North
       * @default 0
       */
      north: number;
      /**
       * To Scale
       * @default true
       */
      to_scale: boolean;
      /** Nodes */
      nodes: components['schemas']['MapNode-Output'][];
      /** Edges */
      edges: components['schemas']['MapEdge-Output'][];
      /** Areas */
      areas: components['schemas']['MapArea-Output'][];
      /** Lines */
      lines: components['schemas']['MapLine-Output'][];
      /**
       * Notes
       * @default
       */
      notes: string;
      origin: components['schemas']['MapOrigin'] | null;
      underlay: components['schemas']['MapUnderlay-Output'] | null;
    };
    /**
     * SiteMapIn
     * @description A drawing to save.
     *
     *     ``renamed_nodes`` (old id to new) names the stations that got another id with this change,
     *     so that the overlays of the dives follow; it adds to the ones the map has.
     */
    SiteMapIn: {
      data: components['schemas']['SiteMap'];
      /**
       * Note
       * @default
       */
      note?: string;
      /** Renamed Nodes */
      renamed_nodes?: {
        [key: string]: string;
      };
    };
    /**
     * SiteMapOut
     * @description A drawn map as stored; ``revision`` counts saves, ``changelog`` says why, newest first.
     *
     *     ``from_commons`` marks a shared map: it cannot be changed here, only copied. Visitors get
     *     no ``underlay``, and no ``origin`` when the site is ``region_only``. ``retired_nodes`` and
     *     ``renamed_nodes`` name the ids a new station may not get; the owner's alone, for the editor.
     */
    SiteMapOut: {
      /**
       * Version
       * @default 3
       */
      version: number;
      /**
       * Kind
       * @default stickmap
       * @enum {string}
       */
      kind: 'stickmap' | 'sitemap';
      /**
       * Title
       * @default
       */
      title: string;
      /**
       * North
       * @default 0
       */
      north: number;
      /**
       * To Scale
       * @default true
       */
      to_scale: boolean;
      /** Nodes */
      nodes: components['schemas']['MapNode-Output'][];
      /** Edges */
      edges: components['schemas']['MapEdge-Output'][];
      /** Areas */
      areas: components['schemas']['MapArea-Output'][];
      /** Lines */
      lines: components['schemas']['MapLine-Output'][];
      /**
       * Notes
       * @default
       */
      notes: string;
      origin: components['schemas']['MapOrigin'] | null;
      underlay: components['schemas']['MapUnderlay-Output'] | null;
      /** Id */
      id: string;
      /** Site Id */
      site_id: string;
      /** Sort */
      sort: number;
      /** Revision */
      revision: number;
      /** Changelog */
      changelog: components['schemas']['ChangeEntry'][];
      /** Updated At */
      updated_at: string | null;
      /**
       * From Commons
       * @default false
       */
      from_commons: boolean;
      /** Retired Nodes */
      retired_nodes?: string[] | null;
      /** Renamed Nodes */
      renamed_nodes?: {
        [key: string]: string;
      } | null;
    };
    /**
     * SiteMapSeedIn
     * @description Where a starter map comes from; ``radius_m`` defaults to one per site type.
     */
    SiteMapSeedIn: {
      /**
       * Source
       * @default osm
       * @constant
       */
      source?: 'osm';
      /** Radius M */
      radius_m?: number | null;
    };
    /**
     * SiteMapSeedOut
     * @description A starter map for a site, not saved: ``map`` is the payload ``POST /maps`` takes.
     *
     *     ``origin`` is the site's position and ``north`` 0; ``elements`` counts the OSM features
     *     the query returned, ``radius_m`` is the radius asked for.
     */
    SiteMapSeedOut: {
      /**
       * Source
       * @constant
       */
      source: 'osm';
      /** Radius M */
      radius_m: number;
      /** Elements */
      elements: number;
      map: components['schemas']['SiteMapDraft'];
    };
    /** SiteOut */
    SiteOut: {
      /** Id */
      id: string;
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /** Full Name */
      full_name: string | null;
      /** Short Name */
      short_name: string | null;
      /** Aliases */
      aliases: string[];
      /** Country */
      country: string | null;
      /** Country Code */
      country_code: string;
      /** Country Name */
      country_name: string;
      /** Region */
      region: string | null;
      /** Region Name */
      region_name: string | null;
      /** Area */
      area: string | null;
      /** System */
      system: string | null;
      /** Site Type */
      site_type: string;
      /** Section Vocabulary */
      section_vocabulary: string[];
      /** Lat */
      lat: number | null;
      /** Lon */
      lon: number | null;
      access: components['schemas']['AccessPoint-Output'] | null;
      /** Location Visibility */
      location_visibility: string;
      /** Water */
      water: string | null;
      /** Halocline */
      halocline: boolean;
      /** Halocline M */
      halocline_m: number | null;
      /** Summary */
      summary: string | null;
      /** Description Md */
      description_md: string;
      /** Max Depth M */
      max_depth_m: number | null;
      /** Dives */
      dives: number;
      /** First Dive */
      first_dive: string | null;
      /** Last Dive */
      last_dive: string | null;
      /** Maps */
      maps: components['schemas']['MapRef'][];
      /** Default Map */
      default_map: string | null;
      /** Attachments */
      attachments: components['schemas']['AttachmentOut'][];
      /** Prices */
      prices: components['schemas']['Price-Output'][];
      /** Sources */
      sources: string[];
      /** Verified */
      verified: string | null;
      /** Geo Source */
      geo_source: string | null;
      /**
       * Origin
       * @default log
       * @enum {string}
       */
      origin: 'log' | 'commons' | 'fork';
      attribution: components['schemas']['Attribution'] | null;
      /**
       * Revision
       * @default 1
       */
      revision: number;
      /** Changelog */
      changelog: components['schemas']['ChangeEntry'][];
      /** Forked From */
      forked_from: string | null;
      private: components['schemas']['SitePrivate'] | null;
      /**
       * Description Html
       * @description The site description as sanitised HTML.
       */
      readonly description_html: string;
    };
    /** SitePatch */
    SitePatch: {
      /** Default Map */
      default_map?: string | null;
      /** Prices */
      prices?: components['schemas']['Price-Input'][] | null;
      /** Location Visibility */
      location_visibility?: ('exact' | 'region_only') | null;
    };
    /**
     * SitePrivate
     * @description Owner-only part of a site; ``pin`` is None for a personal site.
     */
    SitePrivate: {
      /** Notes */
      notes: string | null;
      /** Reference Maps */
      reference_maps: components['schemas']['MapRef'][];
      pin: components['schemas']['PinState'] | null;
    };
    /** SiteRef */
    SiteRef: {
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /** Dives */
      dives: number;
    };
    /** SiteSummary */
    SiteSummary: {
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /** Country Code */
      country_code: string;
      /** Country Name */
      country_name: string;
      /** Region */
      region: string | null;
      /** Area */
      area: string | null;
      /** Lat */
      lat: number | null;
      /** Lon */
      lon: number | null;
      /** Site Type */
      site_type: string;
      /** Water */
      water: string | null;
    };
    /** TagStat */
    TagStat: {
      /** Tag */
      tag: string;
      /** Count */
      count: number;
    };
    /**
     * TankIn
     * @description One cylinder carried on a dive; the first ``back`` tank is the dive's gas.
     */
    TankIn: {
      /** Cylinder */
      cylinder: string;
      /** Volume L */
      volume_l?: number | null;
      /**
       * Gas
       * @default air
       * @enum {string}
       */
      gas?: 'air' | 'nitrox' | 'trimix' | 'oxygen';
      /** O2 Pct */
      o2_pct?: number | null;
      /** O2 Measured Pct */
      o2_measured_pct?: number | null;
      /** He Pct */
      he_pct?: number | null;
      /** Pressure In Bar */
      pressure_in_bar?: number | null;
      /** Pressure Out Bar */
      pressure_out_bar?: number | null;
      /**
       * Role
       * @default back
       * @enum {string}
       */
      role?: 'back' | 'stage' | 'deco' | 'bailout';
    };
    /**
     * TankOut
     * @description The stored tank with its volume resolved from the preset or the text.
     */
    TankOut: {
      /** Cylinder */
      cylinder: string;
      /** Volume L */
      volume_l: number | null;
      /**
       * Gas
       * @default air
       * @enum {string}
       */
      gas: 'air' | 'nitrox' | 'trimix' | 'oxygen';
      /** O2 Pct */
      o2_pct: number | null;
      /** O2 Measured Pct */
      o2_measured_pct: number | null;
      /** He Pct */
      he_pct: number | null;
      /** Pressure In Bar */
      pressure_in_bar: number | null;
      /** Pressure Out Bar */
      pressure_out_bar: number | null;
      /**
       * Role
       * @default back
       * @enum {string}
       */
      role: 'back' | 'stage' | 'deco' | 'bailout';
    };
    /**
     * TemplatePerson
     * @description Someone often dived with; ``dives`` counts the dives together in the last 24 months.
     */
    TemplatePerson: {
      /** Id */
      id: string;
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /** Dives */
      dives: number;
    };
    /**
     * TemplateSite
     * @description A site dived recently, for the top of the site picker.
     */
    TemplateSite: {
      /** Site Id */
      site_id: string;
      /** Name */
      name: string;
      /** Country */
      country: string | null;
      /** Region */
      region: string | null;
      /**
       * Last Dive
       * Format: date
       */
      last_dive: string;
      /** Dives */
      dives: number;
    };
    /**
     * TimelineDive
     * @description The latest public dive, for the front-page link.
     */
    TimelineDive: {
      /** Number */
      number: number;
      /**
       * Date
       * Format: date
       */
      date: string;
      /** Site */
      site: string | null;
    };
    /** TimelineYear */
    TimelineYear: {
      /** Year */
      year: number;
      /** Dives */
      dives: number;
    };
    /** TripBuddy */
    TripBuddy: {
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /** Avatar Url */
      avatar_url: string | null;
      /** Dives */
      dives: number;
    };
    /**
     * TripDetail
     * @description A trip page: the trip, its dives in date order and the sites for its map.
     */
    TripDetail: {
      trip: components['schemas']['TripSummary'];
      /** Dives */
      dives: components['schemas']['DiveListItem'][];
      /** Map Sites */
      map_sites: components['schemas']['MapSite'][];
    };
    /**
     * TripIn
     * @description A trip override as the editor sends it; ``slug`` names its file, so it is a plain slug.
     */
    TripIn: {
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /** Start Date */
      start_date?: string | null;
      /** End Date */
      end_date?: string | null;
      /**
       * Description Md
       * @default
       */
      description_md?: string;
    };
    /**
     * TripOut
     * @description A trip as a dive page shows it; ``day_index`` is the day of the trip the dive fell on.
     */
    TripOut: {
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /** Start Date */
      start_date: string | null;
      /** End Date */
      end_date: string | null;
      /** Description Md */
      description_md: string;
      /** Day Index */
      day_index: number | null;
      /** Days */
      days: number | null;
      /**
       * Custom
       * @default false
       */
      custom: boolean;
      /**
       * Description Html
       * @description The trip description as sanitised HTML.
       */
      readonly description_html: string;
    };
    /**
     * TripRef
     * @description The trip a row of the log belongs to.
     */
    TripRef: {
      /** Slug */
      slug: string;
      /** Name */
      name: string;
    };
    /** TripRegion */
    TripRegion: {
      /** Id */
      id: string;
      /** Name */
      name: string;
    };
    /** TripStats */
    TripStats: {
      /** Dives */
      dives: number;
      /** Minutes */
      minutes: number;
      /** Max Depth M */
      max_depth_m: number | null;
      /** Sites */
      sites: number;
    };
    /**
     * TripSummary
     * @description A trip card, and the head of a trip page; everything counted over visible dives.
     */
    TripSummary: {
      /** Id */
      id: string;
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /**
       * Start Date
       * Format: date
       */
      start_date: string;
      /**
       * End Date
       * Format: date
       */
      end_date: string;
      /** Days */
      days: number;
      /** Countries */
      countries: components['schemas']['CountryStat'][];
      /** Regions */
      regions: components['schemas']['TripRegion'][];
      /** Site Ids */
      site_ids: string[];
      /** Dive Numbers */
      dive_numbers: number[];
      stats: components['schemas']['TripStats'];
      /** Buddies */
      buddies: components['schemas']['TripBuddy'][];
      /**
       * Description Md
       * @default
       */
      description_md: string;
      /** Cover Url */
      cover_url: string | null;
      /**
       * Description Html
       * @description The trip description as sanitised HTML.
       */
      readonly description_html: string;
    };
    /**
     * TripTogether
     * @description A trip a buddy was on, with the number of dives we made together on it.
     */
    TripTogether: {
      /** Slug */
      slug: string;
      /** Name */
      name: string;
      /**
       * Start Date
       * Format: date
       */
      start_date: string;
      /**
       * End Date
       * Format: date
       */
      end_date: string;
      /** Dives */
      dives: number;
    };
    /** ValidationError */
    ValidationError: {
      /** Location */
      loc: (string | number)[];
      /** Message */
      msg: string;
      /** Error Type */
      type: string;
      /** Input */
      input?: unknown;
      /** Context */
      ctx?: Record<string, never>;
    };
    /**
     * VersionOut
     * @description The running build and the majors of the data format and the API it speaks.
     */
    VersionOut: {
      /** Version */
      version: string;
      /** Format */
      format: number;
      /** Api */
      api: number;
    };
    /** YearStat */
    YearStat: {
      /** Year */
      year: number;
      /** Dives */
      dives: number;
      /** Minutes */
      minutes: number;
    };
  };
  responses: never;
  parameters: never;
  requestBodies: never;
  headers: never;
  pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
  version_api_v1_version_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['VersionOut'];
        };
      };
    };
  };
  dive_stats_api_v1_dive_stats_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['DiveStats'];
        };
      };
    };
  };
  dive_summary_api_v1_dive_summary_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['DiveSummary'];
        };
      };
    };
  };
  dive_timeline_api_v1_dive_timeline_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['DiveTimeline'];
        };
      };
    };
  };
  list_dives_api_v1_dive_dives_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['DiveEnvelope'];
        };
      };
    };
  };
  get_dive_api_v1_dive_dives__number__get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        number: number;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['DiveOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  sign_page_api_v1_dive_sign__token__get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        token: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SignPageOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  sign_dive_api_v1_dive_sign__token__post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        token: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['SignIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SignedOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  list_sites_api_v1_dive_sites_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SiteOut'][];
        };
      };
    };
  };
  get_site_api_v1_dive_sites__slug__get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        slug: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SiteDetail'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  list_regions_api_v1_dive_regions_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['RegionOut'][];
        };
      };
    };
  };
  get_region_api_v1_dive_regions__region_id__get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        region_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['RegionOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  list_trips_api_v1_dive_trips_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['TripSummary'][];
        };
      };
    };
  };
  get_trip_api_v1_dive_trips__slug__get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        slug: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['TripDetail'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  list_people_api_v1_dive_people_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['PersonOut'][];
        };
      };
    };
  };
  get_person_api_v1_dive_people__slug__get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        slug: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['PersonDetail'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  gear_api_v1_dive_gear_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['GearPage'];
        };
      };
    };
  };
  magic_link_api_v1_auth_magic_link_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['MagicLinkRequest'];
      };
    };
    responses: {
      /** @description Successful Response */
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['MagicLinkSent'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  verify_api_v1_auth_verify_get: {
    parameters: {
      query: {
        token: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': unknown;
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  verify_post_api_v1_auth_verify_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/x-www-form-urlencoded': components['schemas']['Body_verify_post_api_v1_auth_verify_post'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': unknown;
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  me_api_v1_auth_me_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['Me'];
        };
      };
    };
  };
  logout_api_v1_auth_logout_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
    };
  };
  logout_everywhere_api_v1_auth_logout_everywhere_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
    };
  };
  meta_countries_api_v1_meta_countries_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['CountryOut'][];
        };
      };
    };
  };
  meta_licences_api_v1_meta_licences_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['LicenceOut'][];
        };
      };
    };
  };
  admin_list_dives_api_v1_admin_dives_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['AdminDiveListItem'][];
        };
      };
    };
  };
  admin_create_dive_api_v1_admin_dives_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['DiveIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['DiveAdminOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_next_number_api_v1_admin_dives_next_number_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['NextDiveNumber'];
        };
      };
    };
  };
  admin_dive_template_api_v1_admin_dives_template_get: {
    parameters: {
      query?: {
        site?: string | null;
        date?: string | null;
        before?: number | null;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['DiveTemplateOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_dive_page_api_v1_admin_dives_page_get: {
    parameters: {
      query?: {
        offset?: number;
        limit?: number;
        status?: ('public' | 'private' | 'draft') | null;
        q?: string;
        sort?: 'date' | 'number' | 'depth' | 'duration';
        asc?: boolean;
        site?: string | null;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['AdminDivePage'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_publish_dives_api_v1_admin_dives_publish_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['DivesPublishIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['DivesPublishOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_get_dive_api_v1_admin_dives__number__get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        number: number;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['DiveAdminOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_update_dive_api_v1_admin_dives__number__put: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        number: number;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['DiveIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['DiveAdminOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_delete_dive_api_v1_admin_dives__number__delete: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        number: number;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_patch_dive_api_v1_admin_dives__number__patch: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        number: number;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['DivePatch'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['DiveAdminOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_save_overlay_api_v1_admin_dives__number__map_annotation_put: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        number: number;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['DiveOverlayIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['DiveAdminOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_request_signatures_api_v1_admin_dives__number__sign_requests_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        number: number;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['SignRequestsIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SignRequestsOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_take_sign_link_api_v1_admin_dives__number__sign_requests__person__link_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        number: number;
        person: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SignLinkOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_withdraw_sign_request_api_v1_admin_dives__number__sign_requests__person__delete: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        number: number;
        person: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_delete_buddy_note_api_v1_admin_dives__number__buddy_notes__person__delete: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        number: number;
        person: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_upload_attachment_api_v1_admin_dives__number__attachments_post: {
    parameters: {
      query?: {
        kind?: string;
        public?: boolean | null;
      };
      header?: never;
      path: {
        number: number;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'multipart/form-data': components['schemas']['Body_admin_upload_attachment_api_v1_admin_dives__number__attachments_post'];
      };
    };
    responses: {
      /** @description Successful Response */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['AttachmentOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_upload_site_attachment_api_v1_admin_sites__site_id__attachments_post: {
    parameters: {
      query?: {
        kind?: string;
        public?: boolean | null;
      };
      header?: never;
      path: {
        site_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'multipart/form-data': components['schemas']['Body_admin_upload_site_attachment_api_v1_admin_sites__site_id__attachments_post'];
      };
    };
    responses: {
      /** @description Successful Response */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['AttachmentOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_order_site_attachments_api_v1_admin_sites__site_id__attachments_order_put: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        site_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': string[];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['AttachmentOut'][];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_upload_avatar_api_v1_admin_people__person_id__avatar_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        person_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'multipart/form-data': components['schemas']['Body_admin_upload_avatar_api_v1_admin_people__person_id__avatar_post'];
      };
    };
    responses: {
      /** @description Successful Response */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['AttachmentOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_upload_gear_photo_api_v1_admin_gear_items__item_id__photo_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        item_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'multipart/form-data': components['schemas']['Body_admin_upload_gear_photo_api_v1_admin_gear_items__item_id__photo_post'];
      };
    };
    responses: {
      /** @description Successful Response */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['AttachmentOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_order_attachments_api_v1_admin_dives__number__attachments_order_put: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        number: number;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': string[];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['AttachmentOut'][];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_delete_attachment_api_v1_admin_attachments__media_id__delete: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        media_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_patch_attachment_api_v1_admin_attachments__media_id__patch: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        media_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['AttachmentPatch'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['AttachmentOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_sites_api_v1_admin_sites_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SiteOut'][];
        };
      };
    };
  };
  admin_create_site_api_v1_admin_sites_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['SiteIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SiteOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_sites_nearby_api_v1_admin_sites_nearby_get: {
    parameters: {
      query?: {
        lat?: number | null;
        lon?: number | null;
        name?: string | null;
        radius_m?: number;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['NearbySitesOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_get_site_api_v1_admin_sites__site_id__get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        site_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SiteOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_update_site_api_v1_admin_sites__site_id__put: {
    parameters: {
      query?: {
        fork?: boolean;
      };
      header?: never;
      path: {
        site_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['SiteIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SiteOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_delete_site_api_v1_admin_sites__site_id__delete: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        site_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_patch_site_api_v1_admin_sites__site_id__patch: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        site_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['SitePatch'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SiteOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_pin_site_api_v1_admin_sites__site_id__pin_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        site_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SiteOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_create_map_api_v1_admin_sites__site_id__maps_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        site_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['SiteMapIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SiteMapOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_copy_map_api_v1_admin_maps__map_id__copy_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        map_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SiteMapOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_seed_map_api_v1_admin_sites__site_id__maps_seed_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        site_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['SiteMapSeedIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SiteMapSeedOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_update_map_api_v1_admin_maps__map_id__put: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        map_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['SiteMapIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SiteMapOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_delete_map_api_v1_admin_maps__map_id__delete: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        map_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description Conflict */
      409: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['MapInUseOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_preview_map_api_v1_admin_maps__map_id__changes_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        map_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['SiteMapIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['MapChangeOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_map_dives_api_v1_admin_maps__map_id__dives_get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        map_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['MapDiveOut'][];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_map_versions_api_v1_admin_maps__map_id__versions_get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        map_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['MapVersionOut'][];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_map_version_api_v1_admin_maps__map_id__versions__revision__get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        map_id: string;
        revision: number;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SiteMapOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_restore_map_api_v1_admin_maps__map_id__versions__revision__restore_post: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        map_id: string;
        revision: number;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SiteMapOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_order_maps_api_v1_admin_sites__site_id__maps_order_put: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        site_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': string[];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SiteMapOut'][];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_trips_api_v1_admin_trips_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['TripOut'][];
        };
      };
    };
  };
  admin_create_trip_api_v1_admin_trips_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['TripIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['TripOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_get_trip_api_v1_admin_trips__slug__get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        slug: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['TripOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_update_trip_api_v1_admin_trips__slug__put: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        slug: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['TripIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['TripOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_delete_trip_api_v1_admin_trips__slug__delete: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        slug: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_regions_api_v1_admin_regions_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['RegionOut'][];
        };
      };
    };
  };
  admin_create_region_api_v1_admin_regions_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['RegionIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['RegionOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_update_region_api_v1_admin_regions__region_id__put: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        region_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['RegionIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['RegionOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_delete_region_api_v1_admin_regions__region_id__delete: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        region_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_people_api_v1_admin_people_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['PersonPrivate'][];
        };
      };
    };
  };
  admin_create_person_api_v1_admin_people_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['PersonIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['PersonPrivate'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_get_person_api_v1_admin_people__person_id__get: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        person_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['PersonPrivate'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_update_person_api_v1_admin_people__person_id__put: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        person_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['PersonIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['PersonPrivate'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_delete_person_api_v1_admin_people__person_id__delete: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        person_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_gear_items_api_v1_admin_gear_items_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['GearItemOut'][];
        };
      };
    };
  };
  admin_create_gear_item_api_v1_admin_gear_items_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['GearItemIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['GearItemOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_update_gear_item_api_v1_admin_gear_items__item_id__put: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        item_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['GearItemIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['GearItemOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_delete_gear_item_api_v1_admin_gear_items__item_id__delete: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        item_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_gear_setups_api_v1_admin_gear_setups_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['GearSetupOut'][];
        };
      };
    };
  };
  admin_create_gear_setup_api_v1_admin_gear_setups_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['GearSetupIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['GearSetupOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_update_gear_setup_api_v1_admin_gear_setups__setup_id__put: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        setup_id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['GearSetupIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['GearSetupOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_delete_gear_setup_api_v1_admin_gear_setups__setup_id__delete: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        setup_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_preview_markdown_api_v1_admin_preview_markdown_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['MarkdownPreviewIn'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['MarkdownPreviewOut'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_site_fields_api_v1_admin_meta_site_fields_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['SiteFieldsOut'];
        };
      };
    };
  };
  admin_repo_status_api_v1_admin_repo_status_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['RepoStatus'];
        };
      };
    };
  };
  admin_repo_push_api_v1_admin_repo_push_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['RepoStatus'];
        };
      };
    };
  };
  admin_repo_pull_api_v1_admin_repo_pull_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['RepoStatus'];
        };
      };
    };
  };
  admin_repo_reload_api_v1_admin_repo_reload_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['RepoStatus'];
        };
      };
    };
  };
  admin_import_subsurface_api_v1_admin_import_subsurface_post: {
    parameters: {
      query?: {
        dry_run?: boolean;
        choices?: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'multipart/form-data': components['schemas']['Body_admin_import_subsurface_api_v1_admin_import_subsurface_post'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ImportResult'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_import_shearwater_api_v1_admin_import_shearwater_post: {
    parameters: {
      query?: {
        dry_run?: boolean;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'multipart/form-data': components['schemas']['Body_admin_import_shearwater_api_v1_admin_import_shearwater_post'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ImportResult'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_import_shearwater_cloud_api_v1_admin_import_shearwater_cloud_post: {
    parameters: {
      query?: {
        dry_run?: boolean;
        only?: string | null;
        clock_offset_min?: number;
        link?: string | null;
        join?: string | null;
        split?: string | null;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'multipart/form-data': components['schemas']['Body_admin_import_shearwater_cloud_api_v1_admin_import_shearwater_cloud_post'];
      };
    };
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ImportResult'];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  admin_imports_api_v1_admin_imports_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ImportRecordOut'][];
        };
      };
    };
  };
  admin_commons_pull_api_v1_admin_commons_pull_post: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['CommonsPullOut'];
        };
      };
    };
  };
  admin_commons_sites_api_v1_admin_commons_sites_get: {
    parameters: {
      query?: {
        q?: string;
        /** @description lat,lon; sites within 25 km */
        near?: string | null;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['CommonsSiteHit'][];
        };
      };
      /** @description Validation Error */
      422: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['HTTPValidationError'];
        };
      };
    };
  };
  health_health_get: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Successful Response */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': unknown;
        };
      };
    };
  };
}
