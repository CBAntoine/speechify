package com.cbantoine.pilot

import com.cbantoine.pilot.agent.Box
import com.cbantoine.pilot.agent.UiNode

/** A view tree for tests, written like a layout. */
class FakeNode(
    override val className: String = "android.view.View",
    override val text: CharSequence? = null,
    override val description: CharSequence? = null,
    override val hint: CharSequence? = null,
    override val viewId: String? = null,
    override val bounds: Box = Box(0, 0, 100, 100),
    override val visible: Boolean = true,
    override val clickable: Boolean = false,
    override val longClickable: Boolean = false,
    override val editable: Boolean = false,
    override val password: Boolean = false,
    override val checkable: Boolean = false,
    override val checked: Boolean = false,
    override val scrollable: Boolean = false,
    override val focused: Boolean = false,
    override val selected: Boolean = false,
    override val enabled: Boolean = true,
    override val heading: Boolean = false,
    override val showingHint: Boolean = false,
    override val role: String? = null,
    override val stateText: CharSequence? = null,
    override val canScrollForward: Boolean = false,
    override val canScrollBackward: Boolean = false,
    val children: List<FakeNode> = emptyList(),
) : UiNode {
    override val childCount: Int get() = children.size
    override fun child(index: Int): UiNode? = children.getOrNull(index)
}
