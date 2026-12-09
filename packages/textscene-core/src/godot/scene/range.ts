/** `page`'s default (`range.h:43`). */
export const RANGE_DEFAULT_PAGE = 0;

/** The setters that re-clamp `value`, all four serialised (`range.cpp:405,406,408,409`). */
export const RANGE_VALUE_TRIGGERS = ['min_value', 'max_value', 'page'] as const;

/** `step`'s default (`range.h:42`), which SpinBox's constructor keeps (`spin_box.cpp:723-740`). */
export const RANGE_DEFAULT_STEP = 1;
